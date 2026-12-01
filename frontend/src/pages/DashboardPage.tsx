import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Package,
  Tag,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  Plus,
  ArrowUpRight,
  Clock,
  Snowflake,
  Refrigerator,
  UtensilsCrossed,
  WifiOff,
} from 'lucide-react';
import { contingencyApi, dashboardApi } from '@/services';
import { extractError } from '@/services/api';
import type { DashboardStats } from '@/types';
import { PageLoader } from '@/components/ui/Spinner';
import { LoadError } from '@/components/ui/LoadError';
import { DueTodayPanel } from '@/components/labels/DueTodayPanel';
import { KitchenNumbersCard } from '@/components/labels/KitchenNumbersCard';
import { useAuthStore } from '@/store/authStore';
import { cn } from '@/utils/cn';

export function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const isAdmin = useAuthStore((state) => state.user?.role === 'ADMIN');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await dashboardApi.getStats();
      setStats(data.data);
    } catch (err) {
      setStats(null);
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Plano B (ADMIN): quedas de rede ainda não conferidas. Se falhar, o cartão simplesmente não aparece.
  const [pendingOutages, setPendingOutages] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    contingencyApi.listOutages(true)
      .then(({ data }) => { if (active) setPendingOutages(data.meta?.pendingCount ?? 0); })
      .catch(() => { /* sem erro na tela */ });
    return () => { active = false; };
  }, [isAdmin]);

  if (loading) return <PageLoader />;
  if (!stats) return (
    <LoadError
      title="Não foi possível carregar as estatísticas."
      message={error}
      onRetry={() => void load()}
    />
  );

  const { products, labels, topProducts } = stats;

  return (
    <div className="space-y-8">
      {/* ── Top Bar / Page Header ──────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-charcoal-800 tracking-tight">
            Controle de Produtos
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium">
            Monitoramento de validades e etiquetas
          </p>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex items-center gap-2.5">
          {isAdmin && (
            <button
              onClick={() => navigate('/products/new')}
              className="btn btn-outline py-2.5 px-4 text-xs sm:text-sm"
            >
              <Plus className="w-4 h-4 text-slate-500" />
              <span>Cadastrar Produto</span>
            </button>
          )}
          <button
            onClick={() => navigate('/products', { state: { etiquetar: true } })}
            className="btn btn-accent py-2.5 px-4 text-xs sm:text-sm shadow-sm"
          >
            <Tag className="w-4 h-4" />
            <span>Etiquetar um produto</span>
          </button>
        </div>
      </div>

      {isAdmin && pendingOutages > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/80 p-4">
          <div className="flex items-center gap-3">
            <WifiOff className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
            <p className="text-sm font-bold text-amber-950">
              Plano B: {pendingOutages} {pendingOutages === 1 ? 'queda' : 'quedas'} de rede para conferir
            </p>
          </div>
          <Link to="/contingency" className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100/50">
            Abrir Plano B
          </Link>
        </div>
      )}

      {/* ── Descarte do dia ───────────────────────────────── */}
      <DueTodayPanel />

      {/* ── Estoque (lotes fechados) ─────────────────────── */}
      <section aria-labelledby="estoque-titulo" className="space-y-4">
        <div>
          <h3 id="estoque-titulo" className="text-base font-bold text-charcoal-800">Estoque (lotes fechados)</h3>
          <p className="text-xs text-slate-500 font-medium">A validade do alimento já aberto está na etiqueta (menu Etiquetas). O que vence hoje e amanhã aparece em Descarte do dia.</p>
        </div>
      {/* ── Critical Alert Banner (if any expiring) ────────── */}
      {products.expiring > 0 && (
        <div className="flex items-center justify-between gap-3 p-4 bg-amber-50/80 border border-amber-200/80 rounded-2xl shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950">
                {products.expiring} {products.expiring === 1 ? 'produto com lote fechado vencendo' : 'produtos com lote fechado vencendo'} em 7 dias
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Use primeiro esses lotes (rotação prioritária). Não é a validade do alimento aberto.
              </p>
            </div>
          </div>
          <button
            onClick={() => navigate('/products?status=expiring')}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 bg-white px-3 py-1.5 rounded-lg border border-amber-300 hover:bg-amber-100/50 transition-colors shrink-0"
          >
            <span>Ver itens</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── KPI de estoque (lotes fechados) ───── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Produtos cadastrados"
          description="Itens ativos no catálogo"
          value={products.total}
          icon={Package}
          variant="brand"
          onClick={() => navigate('/products')}
        />
        <StatCard
          label="Produtos com lote em dia"
          description="Lote fechado dentro da validade"
          value={products.valid}
          icon={CheckCircle2}
          variant="emerald"
          onClick={() => navigate('/products?status=valid')}
        />
        <StatCard
          label="Produtos com lote vencendo (7 dias)"
          description="Lote fechado, use primeiro"
          value={products.expiring}
          icon={Clock}
          variant="amber"
          onClick={() => navigate('/products?status=expiring')}
        />
        <StatCard
          label="Produtos com lote vencido"
          description="Validade do fabricante vencida"
          value={products.expired}
          icon={AlertTriangle}
          variant="rose"
          onClick={() => navigate('/products?status=expired')}
        />
      </div>
      </section>

      {isAdmin && <KitchenNumbersCard />}

      {/* ── Main Content Grid (Etiquetas + Mais Utilizados) ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Resumo de Rotulagem */}
        <div className="card p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-orange-50 text-brand-600 border border-orange-100 flex items-center justify-center">
                  <Tag className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-charcoal-800 text-base">Atividade de Rotulagem</h3>
              </div>
              <button
                onClick={() => navigate('/labels')}
                className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1"
              >
                <span>Histórico</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <MetricRow
                label="Total de etiquetas geradas"
                value={labels.total}
                badge="Geral"
              />
              <MetricRow
                label="Manipulados hoje"
                value={labels.today}
                badge="Hoje"
                highlight={labels.today > 0}
              />
              <MetricRow
                label="Manipulados nesta semana"
                value={labels.thisWeek}
              />
            </div>

            <div className="mt-6 pt-5 border-t border-slate-100">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-3">
                Distribuição por Armazenamento
              </span>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <Refrigerator className="w-4 h-4 text-sky-600 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs text-slate-500 block truncate">Refrigerado</span>
                    <span className="text-sm font-bold text-charcoal-800">{labels.byStorage['REFRIGERADO'] ?? 0}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <Snowflake className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs text-slate-500 block truncate">Congelado</span>
                    <span className="text-sm font-bold text-charcoal-800">{labels.byStorage['CONGELADO'] ?? 0}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <Package className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <span className="text-xs text-slate-500 block truncate">Ambiente</span>
                    <span className="text-sm font-bold text-charcoal-800">{labels.byStorage['AMBIENTE'] ?? 0}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <button
            onClick={() => navigate('/products', { state: { etiquetar: true } })}
            className="btn btn-outline w-full mt-6 text-xs font-bold"
          >
            Etiquetar um produto
          </button>
        </div>

        {/* Top Produtos mais etiquetados (Estilo Lista Ilustrativa) */}
        <div className="card p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-slate-100 text-charcoal-800 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-charcoal-800 text-base">Produtos Mais Etiquetados</h3>
                <p className="text-xs text-slate-400">Itens com maior rotatividade e manipulação na cozinha</p>
              </div>
            </div>
            <button
              onClick={() => navigate('/products')}
              className="text-xs font-semibold text-slate-500 hover:text-charcoal-900"
            >
              Ver todos
            </button>
          </div>

          {topProducts.length === 0 ? (
            <div className="py-12 text-center">
              <UtensilsCrossed className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-600">Nenhuma etiqueta registrada ainda</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Ao gerar etiquetas para produtos manipulados, os itens mais frequentes aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {topProducts.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate(isAdmin ? `/products/${p.id}/edit` : `/labels/new?productId=${p.id}`)}
                  className="group flex w-full items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-100 bg-white hover:bg-slate-50/80 hover:border-slate-200 transition-all text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-100/60 text-brand-600 flex items-center justify-center font-bold text-sm shrink-0">
                      #{i + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-charcoal-800 group-hover:text-brand-600 transition-colors truncate">
                        {p.name}
                      </div>
                      <div className="text-xs text-slate-400 flex items-center gap-2 truncate">
                        <span>Marca: {p.brand}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-charcoal-800 border border-slate-200/60">
                      {p.labelCount} {p.labelCount === 1 ? 'etiqueta' : 'etiquetas'}
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-charcoal-800 transition-colors" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Sub-components & Helpers ────────────────────────────

interface StatCardProps {
  label: string;
  description: string;
  value: number;
  icon: React.ElementType;
  variant: 'brand' | 'emerald' | 'amber' | 'rose';
  onClick?: () => void;
}

const variantStyles = {
  brand: {
    squircle: 'bg-orange-50 text-brand-600 border border-orange-100',
    borderHover: 'hover:border-orange-200',
    number: 'text-charcoal-900',
  },
  emerald: {
    squircle: 'bg-emerald-50 text-emerald-600 border border-emerald-100',
    borderHover: 'hover:border-emerald-200',
    number: 'text-charcoal-900',
  },
  amber: {
    squircle: 'bg-amber-50 text-amber-600 border border-amber-100',
    borderHover: 'hover:border-amber-200',
    number: 'text-charcoal-900',
  },
  rose: {
    squircle: 'bg-rose-50 text-rose-600 border border-rose-100',
    borderHover: 'hover:border-rose-200',
    number: 'text-charcoal-900',
  },
};

function StatCard({ label, description, value, icon: Icon, variant, onClick }: StatCardProps) {
  const styles = variantStyles[variant];

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'card p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-card-hover group',
        styles.borderHover
      )}
    >
      <div className="flex items-center justify-between mb-4">
        <div className={cn('w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105', styles.squircle)}>
          <Icon className="w-5 h-5" />
        </div>
        <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-slate-600 transition-colors" />
      </div>
      <div className={cn('text-3xl sm:text-4xl font-extrabold tracking-tight', styles.number)}>
        {value}
      </div>
      <div className="text-sm font-bold text-charcoal-800 mt-1">{label}</div>
      <div className="text-xs text-slate-400 mt-0.5 font-medium">{description}</div>
    </button>
  );
}

function MetricRow({ label, value, badge, highlight }: {
  label: string;
  value: number;
  badge?: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-center justify-between text-sm py-1.5">
      <div className="flex items-center gap-2">
        <span className="text-slate-500 font-medium">{label}</span>
        {badge && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 uppercase">
            {badge}
          </span>
        )}
      </div>
      <span className={cn('font-bold', highlight ? 'text-brand-600' : 'text-charcoal-800')}>
        {value}
      </span>
    </div>
  );
}
