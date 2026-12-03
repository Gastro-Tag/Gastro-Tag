import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  AlertTriangle, BookOpenCheck, ChevronDown, ChevronUp, History, Info, Plus, Power, RefreshCw, Thermometer,
} from 'lucide-react';
import { StorageIcon } from '@/components/ui/StorageIcon';
import { productApi, ruleApi, settingsApi } from '@/services';
import { extractError } from '@/services/api';
import type {
  CreateRuleDTO, Product, ProductWithoutRule, ProductsWithoutRuleMeta, RuleFilters, RuleSourceType, RuleVersionDTO, ShelfLifeRule, StorageType, AppSettings,
} from '@/types';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { LoadError } from '@/components/ui/LoadError';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Pagination } from '@/components/ui/Pagination';
import { InlineLoader, Spinner } from '@/components/ui/Spinner';
import { useToastContext } from '@/components/ui/Toast';
import { formatBR, formatDateTimeBR } from '@/utils/date';
import { formatTemperatureRange } from '@/utils/temperature';
import { cn } from '@/utils/cn';
import { GUARDA_BACKUP_TEXT, GUARDA_NORM_TEXT, GUARDA_RETENTION_TEXT, GUARDA_TITLE } from '@/utils/guarda';
import { PrintTestPanel } from '@/components/labels/PrintTestPanel';
import { LABEL_TEMPLATES, setKitchenLabelTemplate, type LabelTemplateId } from '@/utils/labelTemplates';
import { EXPIRY_MONTHS_MAX, EXPIRY_MONTHS_MIN, parseExpiryMonths, toastAvisoValidade } from '@/utils/expiryWarning';
import { RULES_TABS, nextRulesTab, parseRulesTab, showBlockingBadge, type RulesTab } from '@/utils/rulesTabs';
import { BLOQUEADO_NAO_IMPRIME, confirmaBloqueio, semRegraResumo, toastBloqueio, usaDiasDoCadastro } from '@/utils/semRegra';

const SOURCE_TYPE_LABEL: Record<RuleSourceType, string> = {
  NORMA_LEGAL: 'Norma legal',
  REFERENCIA_TECNICA: 'Referência técnica',
  FABRICANTE: 'Fabricante',
  PROCEDIMENTO_INTERNO: 'Procedimento interno',
};
const SOURCE_TYPES = Object.keys(SOURCE_TYPE_LABEL) as RuleSourceType[];
const STORAGE_LABEL: Record<StorageType, string> = { REFRIGERADO: 'Refrigerado', CONGELADO: 'Congelado', AMBIENTE: 'Ambiente' };

type Dialog =
  | { kind: 'create'; prefill?: RulePrefill }
  | { kind: 'version'; rule: ShelfLifeRule }
  | { kind: 'history'; rule: ShelfLifeRule }
  | { kind: 'deactivate'; rule: ShelfLifeRule }
  | { kind: 'enable-block'; counts: { total: number; missingCount: number } | null }
  | null;

interface RulePrefill { productId: string; productLabel: string; storageType: StorageType }

/** Quantos produtos aparecem antes de "Mostrar todos". */
const MISSING_PREVIEW = 5;

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function targetName(rule: ShelfLifeRule): string {
  return rule.product ? `${rule.product.name} (${rule.product.brand})` : `Categoria: ${rule.category ?? '—'}`;
}

export function ShelfLifeRulesPage() {
  const { toast } = useToastContext();
  const [rules, setRules] = useState<ShelfLifeRule[]>([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1, page: 1 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(1);
  const [productId, setProductId] = useState('');
  const [category, setCategory] = useState('');
  const [storageType, setStorageType] = useState<StorageType | ''>('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<ProductWithoutRule[]>([]);
  const [missingMeta, setMissingMeta] = useState<ProductsWithoutRuleMeta>({ total: 0, missingCount: 0 });
  const [missingLoading, setMissingLoading] = useState(true);
  const [missingError, setMissingError] = useState('');

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [settingsBusy, setSettingsBusy] = useState(false);

  const missingRequest = useRef(0);
  const rulesRequest = useRef(0);
  const focusedHighlight = useRef<string | null>(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseRulesTab(searchParams.get('aba'));
  const [highlightId, setHighlightId] = useState<string | null>(null);

  function selectTab(next: RulesTab) {
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (next === 'regras') params.delete('aba'); else params.set('aba', next);
      return params;
    }, { replace: true });
  }

  async function saveExpiryMonths(value: number | null) {
    setSettingsBusy(true);
    try {
      const { data } = await settingsApi.update({ expiryWarningMonths: value });
      setSettings(data.data);
      toast(toastAvisoValidade(data.data.expiryWarningMonths ?? null), 'success');
    } catch (error) {
      toast(extractError(error), 'error');
      void fetchSettings();
    } finally {
      setSettingsBusy(false);
    }
  }

  const fetchSettings = useCallback(async () => {
    setSettingsError('');
    try {
      const { data } = await settingsApi.get();
      setSettings(data.data);
    } catch (error) {
      setSettingsError(extractError(error));
    }
  }, []);

  useEffect(() => { void fetchSettings(); }, [fetchSettings]);

  /** Busca a contagem atual antes de confirmar; sem dados, o diálogo fica neutro (nunca diz 0). */
  async function askEnable() {
    setSettingsBusy(true);
    let counts: { total: number; missingCount: number } | null = null;
    try {
      const { data } = await productApi.withoutRule();
      counts = { total: data.meta.total, missingCount: data.meta.missingCount };
      setMissing(data.data);
      setMissingMeta(data.meta);
    } catch { /* counts fica null */ }
    setSettingsBusy(false);
    setDialog({ kind: 'enable-block', counts });
  }

  async function saveRequirement(next: boolean) {
    setSettingsBusy(true);
    try {
      const { data } = await settingsApi.update({ requireValidatedRule: next });
      setSettings(data.data);
      toast(toastBloqueio(next, data.meta.blockedProducts, data.meta.blockedCombinations), 'success');
      setDialog(null);
      void fetchMissing();
    } catch (error) {
      toast(extractError(error), 'error');
      setDialog(null);
      void fetchSettings(); // a resposta pode ter se perdido: o interruptor volta a refletir o servidor
    } finally {
      setSettingsBusy(false);
    }
  }

  async function saveLabelTemplate(value: LabelTemplateId | null) {
    setSettingsBusy(true);
    try {
      const { data } = await settingsApi.update({ labelTemplate: value });
      setSettings(data.data);
      setKitchenLabelTemplate(data.data.labelTemplate);
      toast(value ? 'Modelo de etiqueta padrão da cozinha salvo.' : 'Modelo de etiqueta padrão da cozinha removido.', 'success');
    } catch (error) {
      toast(extractError(error), 'error');
      void fetchSettings();
    } finally {
      setSettingsBusy(false);
    }
  }

  const fetchMissing = useCallback(async () => {
    const request = ++missingRequest.current;
    setMissingLoading(true);
    setMissingError('');
    try {
      const { data } = await productApi.withoutRule();
      if (request !== missingRequest.current) return; // resposta antiga: descarta
      setMissing(data.data);
      setMissingMeta(data.meta);
    } catch (error) {
      if (request !== missingRequest.current) return;
      setMissing([]);
      setMissingError(extractError(error));
    } finally {
      if (request === missingRequest.current) setMissingLoading(false);
    }
  }, []);

  useEffect(() => { void fetchMissing(); }, [fetchMissing]);

  useEffect(() => {
    // O backend limita a 100 por página: percorre todas para o filtro e o formulário.
    void (async () => {
      const all: Product[] = [];
      for (let current = 1; current <= 50; current++) {
        const { data } = await productApi.list({ limit: 100, page: current, sort: 'name', order: 'asc' });
        all.push(...data.data);
        if (!data.meta.hasNext) break;
      }
      setProducts(all);
    })().catch(() => { /* filtro de produto fica parcial/vazio; a lista segue funcionando */ });
    void productApi.getCategories()
      .then(({ data }) => setCategories(data.data))
      .catch(() => { /* idem */ });
  }, []);

  useEffect(() => { setPage(1); }, [productId, category, storageType, includeInactive]);

  const fetchRules = useCallback(async () => {
    const request = ++rulesRequest.current;
    setLoading(true);
    setLoadError('');
    const filters: RuleFilters = {
      page, limit: 20,
      productId: productId || undefined,
      category: category || undefined,
      storageType: storageType || undefined,
      includeInactive: includeInactive || undefined,
    };
    try {
      const { data } = await ruleApi.list(filters);
      if (request !== rulesRequest.current) return; // resposta antiga: descarta
      setRules(data.data);
      setMeta({ total: data.meta.total, totalPages: data.meta.totalPages, page: data.meta.page });
    } catch (error) {
      if (request !== rulesRequest.current) return;
      setRules([]);
      setLoadError(extractError(error));
    } finally {
      if (request === rulesRequest.current) setLoading(false);
    }
  }, [page, productId, category, storageType, includeInactive]);

  useEffect(() => { void fetchRules(); }, [fetchRules]);

  // Regra recém-criada na aba "Sem regra": rola até ela quando estiver na lista; o destaque some sozinho.
  useEffect(() => {
    if (!highlightId || tab !== 'regras' || loading) return;
    const element = document.getElementById(`regra-${highlightId}`);
    if (element) {
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (focusedHighlight.current !== highlightId) { focusedHighlight.current = highlightId; element.focus({ preventScroll: true }); }
    }
    const timer = window.setTimeout(() => setHighlightId(null), 6000);
    return () => window.clearTimeout(timer);
  }, [highlightId, tab, loading, rules]);

  async function deactivate(rule: ShelfLifeRule) {
    setBusy(true);
    try {
      await ruleApi.deactivate(rule.id);
      toast('Regra desativada. As etiquetas já geradas continuam guardadas.', 'success');
      setDialog(null);
      void fetchRules();
      void fetchMissing();
    } catch (error) {
      toast(extractError(error), 'error');
      setDialog(null);
    } finally {
      setBusy(false);
    }
  }

  const hasFilters = Boolean(productId || category || storageType || includeInactive);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="page-title">Regras de validade</h1>
          <p className="page-subtitle">
            {meta.total} {meta.total === 1 ? (includeInactive ? 'regra' : 'regra ativa') : (includeInactive ? 'regras' : 'regras ativas')}{includeInactive ? ' (com inativas)' : ''}
          </p>
        </div>
        <button type="button" className="btn btn-primary shadow-sm" onClick={() => setDialog({ kind: 'create' })}>
          <Plus className="h-4 w-4" />
          <span>Nova regra</span>
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <span>
          O GastroTag não é um catálogo regulatório e não afirma conformidade sanitária. Todos os modelos de etiqueta
          imprimem o produto, a data de abertura e a data de descarte, os campos que a RDC 216/2004 pede para o
          ingrediente aberto (item 4.8.6). Os prazos valem pela fonte e pelo responsável pela validação que você
          informar em cada regra.
        </span>
      </div>

      <div
        role="tablist"
        aria-label="Seções de Regras de validade"
        className="flex gap-1 overflow-x-auto border-b border-slate-200"
        onKeyDown={(event) => {
          const next = nextRulesTab(tab, event.key);
          if (!next) return;
          event.preventDefault();
          selectTab(next);
          document.getElementById(`aba-${next}`)?.focus();
        }}
      >
        {RULES_TABS.map((id) => {
          const selected = tab === id;
          const alert = id === 'sem-regra' && showBlockingBadge(settings?.requireValidatedRule, missingMeta.total);
          const unknownAlert = id === 'sem-regra' && settings?.requireValidatedRule === true && Boolean(missingError);
          const count = id === 'regras' ? (loading ? null : meta.total)
            : id === 'sem-regra' ? ((missingLoading && missing.length === 0) || missingError ? null : missingMeta.total)
              : null;
          const label = id === 'regras' ? 'Regras' : id === 'sem-regra' ? 'Sem regra' : 'Ajustes da cozinha';
          return (
            <button
              key={id}
              id={`aba-${id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`painel-${id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectTab(id)}
              className={cn(
                'inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-4 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                selected ? 'border-brand-500 text-charcoal-800' : 'border-transparent text-slate-500 hover:text-charcoal-800',
              )}
            >
              <span>{label}</span>
              {unknownAlert && (
                <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                  <span aria-hidden="true">!</span>
                  <span className="sr-only">não foi possível verificar produtos bloqueados</span>
                </span>
              )}
              {count !== null && (
                alert ? (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                    <span aria-hidden="true">{count}</span>
                    <span className="sr-only">{count === 1 ? ' produto bloqueado: não imprime' : ' produtos bloqueados: não imprimem'}</span>
                  </span>
                ) : (
                  <span className="text-slate-600">({count})</span>
                )
              )}
            </button>
          );
        })}
      </div>

      {tab === 'regras' && (
        <div id="painel-regras" role="tabpanel" aria-labelledby="aba-regras" className="space-y-6">
          <div className="card grid grid-cols-1 gap-3 bg-white p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-5">
            <select className="input text-xs" aria-label="Filtrar por produto" value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">Todos os produtos</option>
              {products.map((product) => <option key={product.id} value={product.id}>{product.name} — {product.brand}</option>)}
            </select>
            <select className="input text-xs" aria-label="Filtrar por categoria" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas as categorias</option>
              {categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <select className="input text-xs" aria-label="Filtrar por armazenamento" value={storageType} onChange={(e) => setStorageType(e.target.value as StorageType | '')}>
              <option value="">Todo armazenamento</option>
              <option value="REFRIGERADO">Refrigerado</option>
              <option value="CONGELADO">Congelado</option>
              <option value="AMBIENTE">Ambiente</option>
            </select>
            <label className="flex min-h-[2.5rem] items-center gap-2 text-xs font-semibold text-slate-600">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              Mostrar inativas
            </label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void fetchRules()} className="btn btn-outline btn-sm gap-1.5">
                <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
                <span>Atualizar</span>
              </button>
              {hasFilters && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-slate-500"
                  onClick={() => { setProductId(''); setCategory(''); setStorageType(''); setIncludeInactive(false); }}
                >
                  Limpar filtros
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <InlineLoader text="Carregando regras…" />
          ) : loadError ? (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-rose-50 p-4 text-xs font-semibold text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{loadError}</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void fetchRules()}>Tentar de novo</button>
            </div>
          ) : rules.length === 0 ? (
            <EmptyState
              icon="📋"
              title="Nenhuma regra encontrada"
              desc={hasFilters
                ? 'Nenhuma regra corresponde aos filtros. Sem regra, a etiqueta usa o prazo do cadastro do produto, com aviso.'
                : 'Sem regra validada, a etiqueta usa o prazo do cadastro do produto, com aviso. Cadastre uma regra com fonte e responsável.'}
              action={<button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'create' })}><Plus className="h-4 w-4" /> Nova regra</button>}
            />
          ) : (
            <>
              <ul className="space-y-3">
                {rules.map((rule) => (
                  <li key={rule.id}>
                    <RuleCard
                      rule={rule}
                      highlight={rule.id === highlightId}
                      onVersion={() => setDialog({ kind: 'version', rule })}
                      onHistory={() => setDialog({ kind: 'history', rule })}
                      onDeactivate={() => setDialog({ kind: 'deactivate', rule })}
                    />
                  </li>
                ))}
              </ul>
              <Pagination page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
            </>
          )}
        </div>
      )}

      {tab === 'sem-regra' && (
        <div id="painel-sem-regra" role="tabpanel" aria-labelledby="aba-sem-regra" className="space-y-6">
          <MissingRulesSection
            blocking={settings?.requireValidatedRule === true}
            items={missing}
            meta={missingMeta}
            loading={missingLoading}
            error={missingError}
            onRetry={() => void fetchMissing()}
            onCreate={(item, storage) => setDialog({
              kind: 'create',
              prefill: { productId: item.id, productLabel: `${item.name} — ${item.brand}`, storageType: storage },
            })}
          />
        </div>
      )}

      {tab === 'ajustes' && (
        <div id="painel-ajustes" role="tabpanel" aria-labelledby="aba-ajustes" className="space-y-6">
          <RequireRuleCard
            settings={settings}
            error={settingsError}
            busy={settingsBusy}
            onRetry={() => void fetchSettings()}
            onToggle={() => {
              if (!settings || settingsBusy) return;
              if (settings.requireValidatedRule) void saveRequirement(false);
              else void askEnable();
            }}
          />
          {settings && <KitchenTemplateCard settings={settings} busy={settingsBusy} onSave={(value) => void saveLabelTemplate(value)} />}

          {settings && <ExpiryWarningCard settings={settings} busy={settingsBusy} onSave={(value) => void saveExpiryMonths(value)} />}
          <GuardaCard />
          <p className="text-xs leading-relaxed text-slate-500">
            O cabeçalho do relatório (nome da cozinha e responsável técnico) fica em <Link to="/reports" className="font-semibold text-brand-700 underline">Relatório</Link>.
            O registro de temperatura dos equipamentos fica em <Link to="/equipment" className="font-semibold text-brand-700 underline">Temperaturas</Link>.
          </p>
        </div>
      )}

      {(dialog?.kind === 'create' || dialog?.kind === 'version') && (
        <RuleFormDialog
          rule={dialog.kind === 'version' ? dialog.rule : null}
          prefill={dialog.kind === 'create' ? dialog.prefill : undefined}
          products={products}
          categories={categories}
          onClose={() => setDialog(null)}
          onSaved={(message, created) => {
            toast(message, 'success');
            const fromMissing = dialog.kind === 'create' && Boolean(dialog.prefill);
            setDialog(null);
            if (fromMissing && created) {
              // Filtra pelo alvo da regra criada (produto, ou categoria se for de categoria), para ela aparecer
              // mesmo fora da página 1, e a destaca.
              const nextProduct = created.productId ?? '';
              const nextCategory = created.productId ? '' : (created.category ?? '');
              const changes = productId !== nextProduct || category !== nextCategory || storageType !== ''
                || includeInactive || page !== 1;
              setProductId(nextProduct); setCategory(nextCategory); setStorageType(''); setIncludeInactive(false); setPage(1);
              setHighlightId(created.id);
              selectTab('regras');
              void fetchMissing();
              // Com filtro novo, o efeito de filtros já busca; só busca à mão se nada mudou.
              if (!changes) void fetchRules();
              return;
            }
            void fetchRules(); void fetchMissing();
          }}
        />
      )}
      {dialog?.kind === 'history' && <HistoryDialog rule={dialog.rule} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog?.kind === 'enable-block'}
        title="Exigir regra validada?"
        body={(
          <>
            {dialog?.kind === 'enable-block' ? confirmaBloqueio(dialog.counts) : ''} O operador será orientado a chamar o gerente
            para cadastrar a regra.
          </>
        )}
        confirmLabel={settingsBusy ? 'Ligando…' : 'Ligar exigência'}
        onCancel={() => { if (!settingsBusy) setDialog(null); }}
        onConfirm={() => { if (!settingsBusy) void saveRequirement(true); }}
      />
      <ConfirmDialog
        open={dialog?.kind === 'deactivate'}
        danger
        title="Desativar regra?"
        body={dialog?.kind === 'deactivate' ? (
          <>
            A regra de <strong>{targetName(dialog.rule)}</strong> ({STORAGE_LABEL[dialog.rule.storageType]}) deixa de valer
            para novas etiquetas. As etiquetas já geradas continuam guardadas.{' '}
            {settings?.requireValidatedRule
              ? 'Com o bloqueio ligado, o produto deixa de imprimir até ter outra regra.'
              : 'Sem outra regra, o cálculo volta ao prazo do cadastro do produto, com aviso de prazo sem regra validada.'}
          </>
        ) : null}
        confirmLabel={busy ? 'Desativando…' : 'Desativar'}
        onCancel={() => { if (!busy) setDialog(null); }}
        onConfirm={() => { if (dialog?.kind === 'deactivate' && !busy) void deactivate(dialog.rule); }}
      />
    </div>
  );
}

// ── Produtos sem regra validada ───────────────────────────
function GuardaCard() {
  return (
    <section className="card bg-white p-4 sm:p-5" aria-labelledby="guarda-titulo">
      <h2 id="guarda-titulo" className="text-base font-bold text-charcoal-800">{GUARDA_TITLE}</h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-700">{GUARDA_RETENTION_TEXT}</p>
      <p className="mt-2 text-sm leading-relaxed text-slate-700">{GUARDA_BACKUP_TEXT}</p>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">{GUARDA_NORM_TEXT}</p>
    </section>
  );
}

function RequireRuleCard({ settings, error, busy, onRetry, onToggle }: {
  settings: AppSettings | null;
  error: string;
  busy: boolean;
  onRetry: () => void;
  onToggle: () => void;
}) {
  if (error && !settings) return <LoadError title="Não foi possível carregar a configuração." message={error} onRetry={onRetry} />;
  if (!settings) return <InlineLoader text="Carregando configuração…" />;
  const on = settings.requireValidatedRule;
  return (
    <section className="card bg-white p-4 sm:p-5" aria-labelledby="exigir-regra-titulo">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="exigir-regra-titulo" className="text-base font-bold text-charcoal-800">Exigir regra validada para imprimir</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {on
              ? 'Ligado: a etiqueta de produto sem regra validada é recusada e o operador é orientado a chamar o gerente. Dividir etiquetas de produtos removidos do catálogo e sem regra também fica bloqueado.'
              : 'Desligado: a etiqueta de produto sem regra validada sai com aviso, usando os dias do cadastro do produto.'}
          </p>
          {settings.updatedAt && settings.updatedByName && (
            <p className="mt-1 text-[11px] text-slate-600">
              Configurações alteradas por {settings.updatedByName} em {formatDateBRManaus(settings.updatedAt)}
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="exigir-regra-titulo"
          disabled={busy}
          onClick={onToggle}
          className={cn(
            'relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-60',
            on ? 'bg-brand-500' : 'bg-slate-300',
          )}
        >
          <span className={cn('inline-block h-6 w-6 rounded-full bg-white shadow transition-transform', on ? 'translate-x-7' : 'translate-x-1')} />
          <span className="sr-only">{on ? 'Ligado' : 'Desligado'}</span>
        </button>
      </div>
    </section>
  );
}

function KitchenTemplateCard({ settings, busy, onSave }: {
  settings: AppSettings;
  busy: boolean;
  onSave: (value: LabelTemplateId | null) => void;
}) {
  const current = settings.labelTemplate ?? null;
  const options: { id: LabelTemplateId | null; name: string }[] = [{ id: null, name: 'Não definido' }, ...LABEL_TEMPLATES];
  return (
    <section className="card bg-white p-4 sm:p-5" aria-labelledby="modelo-cozinha-titulo">
      <h2 id="modelo-cozinha-titulo" className="text-base font-bold text-charcoal-800">Modelo de etiqueta padrão da cozinha</h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        Vale em todos os aparelhos, no painel e no totem. Um aparelho com exceção própria continua usando a dele.
        Sem padrão e sem exceção, a etiqueta sai em A4 com aviso.
      </p>
      <div role="radiogroup" aria-labelledby="modelo-cozinha-titulo" className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const selected = option.id === current;
          return (
            <button
              key={option.id ?? 'none'}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={busy}
              onClick={() => { if (!selected) onSave(option.id); }}
              className={cn(
                'min-h-11 rounded-xl border p-3 text-left text-xs font-bold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60',
                selected ? 'border-brand-500 bg-brand-50 text-charcoal-800' : 'border-slate-200 text-slate-700 hover:border-slate-300',
              )}
            >
              {option.name}
            </button>
          );
        })}
      </div>
      <PrintTestPanel className="mt-4 border-t border-slate-100 pt-3" />
    </section>
  );
}

function ExpiryWarningCard({ settings, busy, onSave }: {
  settings: AppSettings;
  busy: boolean;
  onSave: (value: number | null) => void;
}) {
  const saved = settings.expiryWarningMonths ?? null;
  const [text, setText] = useState(saved === null ? '' : String(saved));
  const [touched, setTouched] = useState(false);
  useEffect(() => { setText(saved === null ? '' : String(saved)); setTouched(false); }, [saved]);
  const { value, error } = parseExpiryMonths(text);
  const unchanged = !error && value === saved;
  return (
    <section className="card bg-white p-4 sm:p-5" aria-labelledby="aviso-validade-titulo">
      <h2 id="aviso-validade-titulo" className="text-base font-bold text-charcoal-800">Aviso de validade digitada distante</h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        Quando o operador digita a validade da embalagem, o sistema avisa se ela passa deste limite e pede para conferir a
        data. O número é uma escolha da cozinha, não um limite regulatório. Vazio = desligado.
      </p>
      <form
        className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (!error && !unchanged && !busy) onSave(value);
        }}
      >
        <div className="sm:w-80">
          <label htmlFor="aviso-validade-meses" className="mb-1 block text-xs font-semibold text-slate-600">
            Avisar quando a validade digitada passar de (meses)
          </label>
          <input
            id="aviso-validade-meses"
            className="input"
            type="text"
            inputMode="numeric"
            placeholder={`Vazio = desligado (${EXPIRY_MONTHS_MIN} a ${EXPIRY_MONTHS_MAX})`}
            value={text}
            disabled={busy}
            aria-invalid={touched && Boolean(error)}
            aria-describedby={touched && error ? 'aviso-validade-erro' : undefined}
            onChange={(event) => { setText(event.target.value); setTouched(true); }}
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || unchanged || Boolean(error)}>
          {busy ? <Spinner size="sm" className="text-white" /> : <span>Salvar</span>}
        </button>
      </form>
      {touched && error && <p id="aviso-validade-erro" role="alert" className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>}
    </section>
  );
}

function formatDateBRManaus(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Manaus' }).format(date);
}

function MissingRulesSection({ blocking, items, meta, loading, error, onRetry, onCreate }: {
  blocking: boolean;
  items: ProductWithoutRule[];
  meta: ProductsWithoutRuleMeta;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onCreate: (item: ProductWithoutRule, storage: StorageType) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(true);
  const visible = showAll ? items : items.slice(0, MISSING_PREVIEW);

  if (loading && items.length === 0 && !error) return <InlineLoader text="Carregando produtos sem regra…" />;
  if (error) return <LoadError title="Não foi possível carregar os produtos sem regra." message={error} onRetry={onRetry} />;

  return (
    <section className="card bg-white p-4 sm:p-5" aria-labelledby="sem-regra-titulo" aria-busy={loading}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="sem-regra-titulo" className="text-base font-bold text-charcoal-800">Produtos sem regra validada</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {items.length === 0
              ? 'Todos os produtos ativos têm regra validada para os armazenamentos em uso.'
              : semRegraResumo(meta.total, meta.missingCount)}
            {loading && <span className="ml-2 text-slate-600">Atualizando…</span>}
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1.5"
            aria-expanded={open}
            aria-controls="sem-regra-lista"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
            <span>{open ? 'Recolher' : 'Expandir'}</span>
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div id="sem-regra-lista" className="mt-4 space-y-3" hidden={!open}>
          <p className="text-xs leading-relaxed text-slate-500">
            {blocking
              ? 'Estes produtos não imprimem etiqueta enquanto a exigência de regra validada estiver ligada.'
              : 'Estes produtos imprimem etiqueta com aviso de prazo sem regra validada, usando os dias do cadastro do produto.'}
          </p>
          <ul className="space-y-2">
            {visible.map((item) => (
              <li key={item.id} className="rounded-xl border border-slate-200 p-3">
                <p className="break-words text-sm font-bold text-charcoal-800">
                  {item.name} <span className="font-medium text-slate-500">· {item.brand}</span>
                </p>
                <p className="text-[11px] text-slate-600">{item.category ?? 'Sem categoria'}</p>
                <ul className="mt-2 space-y-2">
                  {item.missing.map((entry) => {
                    return (
                      <li key={entry.storageType} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                          <StorageIcon type={entry.storageType} className="h-3.5 w-3.5" />
                          <strong>{STORAGE_LABEL[entry.storageType]}</strong>
                          {blocking
                            ? <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-1.5 py-0.5 font-bold text-red-700"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{BLOQUEADO_NAO_IMPRIME}</span>
                            : <span>{usaDiasDoCadastro(entry.productDays)}</span>}
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm gap-1.5 self-start sm:self-auto"
                          aria-label={`Criar regra para ${item.name} (${item.brand}), ${STORAGE_LABEL[entry.storageType].toLowerCase()}`}
                          onClick={() => onCreate(item, entry.storageType)}
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Criar regra
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          {items.length > MISSING_PREVIEW && (
            <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>
              {showAll ? 'Mostrar menos' : `Mostrar todos (${items.length})`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// ── Cartão ────────────────────────────────────────────────
function RuleCard({ rule, highlight, onVersion, onHistory, onDeactivate }: {
  rule: ShelfLifeRule; highlight?: boolean; onVersion: () => void; onHistory: () => void; onDeactivate: () => void;
}) {
  const range = formatTemperatureRange(rule.minTemperature, rule.maxTemperature);
  return (
    <div id={`regra-${rule.id}`} tabIndex={-1} className={cn('card flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between', !rule.active && 'bg-slate-50 opacity-80', highlight && 'ring-2 ring-brand-500', 'focus:outline-none')}>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 break-words text-base font-bold text-charcoal-800">{targetName(rule)}</h3>
          <span className="tag">v{rule.version}</span>
          {!rule.active && <span className="badge badge-expired">Inativa</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <StorageIcon type={rule.storageType} className="h-3.5 w-3.5" />
            {STORAGE_LABEL[rule.storageType]}
          </span>
          <span>Prazo: <strong className="text-charcoal-800">{rule.shelfLifeDays} {rule.shelfLifeDays === 1 ? 'dia' : 'dias'}</strong></span>
          {range && (
            <span className="inline-flex items-center gap-1"><Thermometer className="h-3.5 w-3.5 text-slate-400" />{range}</span>
          )}
        </div>
        <div className="text-xs text-slate-500">
          <span className="tag mr-2">{SOURCE_TYPE_LABEL[rule.sourceType]}</span>
          <span className="break-words">{rule.source}</span>
        </div>
        {rule.observation && <p className="break-words text-xs text-slate-500">Obs.: {rule.observation}</p>}
        <p className="text-[11px] text-slate-600">
          {rule.validatedByName ? `Validada por ${rule.validatedByName}` : 'Responsável pela validação não registrado'}{rule.validatedAt ? ` em ${formatBR(rule.validatedAt)}` : ''}
          {rule.createdBy ? ` · cadastrada por ${rule.createdBy.name}` : ''}
          {!rule.active && rule.deactivatedAt ? ` · desativada em ${formatDateTimeBR(rule.deactivatedAt)}` : ''}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 border-t border-slate-100 pt-3 lg:max-w-xs lg:justify-end lg:border-t-0 lg:pt-0">
        {rule.active && (
          <button type="button" className="btn btn-outline btn-sm gap-1.5" onClick={onVersion}>
            <BookOpenCheck className="h-3.5 w-3.5" /> Nova versão
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm gap-1.5" onClick={onHistory}>
          <History className="h-3.5 w-3.5" /> Histórico
        </button>
        {rule.active && (
          <button type="button" className="btn btn-ghost btn-sm gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700" onClick={onDeactivate}>
            <Power className="h-3.5 w-3.5" /> Desativar
          </button>
        )}
      </div>
    </div>
  );
}

// ── Formulário (criar / nova versão) ──────────────────────
interface FormState {
  target: 'product' | 'category';
  productId: string;
  category: string;
  storageType: StorageType;
  shelfLifeDays: string;
  minTemperature: string;
  maxTemperature: string;
  sourceType: RuleSourceType;
  source: string;
  observation: string;
  validatedByName: string;
  validatedAt: string;
}

function tempText(value: number | null | undefined): string {
  return value == null ? '' : String(value).replace('.', ',');
}

/** Campo opcional: vazio vira null; inválido vira undefined. Faixa da API: −50 a 100. */
function parseOptionalTemp(text: string): number | null | undefined {
  const clean = text.replace(/[−‒–]/g, '-').replace(/\s+/g, '').replace(',', '.');
  if (clean === '') return null;
  if (!/^[-+]?\d+(\.\d+)?$/.test(clean)) return undefined;
  const value = Number(clean);
  return value >= -50 && value <= 100 ? value : undefined;
}

function RuleFormDialog({ rule, prefill, products, categories, onClose, onSaved }: {
  rule: ShelfLifeRule | null;
  prefill?: RulePrefill;
  products: Product[];
  categories: string[];
  onClose: () => void;
  onSaved: (message: string, created?: ShelfLifeRule) => void;
}) {
  const isVersion = rule !== null;
  const today = useMemo(todayLocal, []);
  const [form, setForm] = useState<FormState>(() => ({
    target: rule?.category ? 'category' : 'product',
    productId: rule?.productId ?? prefill?.productId ?? '',
    category: rule?.category ?? '',
    storageType: rule?.storageType ?? prefill?.storageType ?? 'REFRIGERADO',
    shelfLifeDays: rule ? String(rule.shelfLifeDays) : '',
    minTemperature: tempText(rule?.minTemperature),
    maxTemperature: tempText(rule?.maxTemperature),
    sourceType: rule?.sourceType ?? 'REFERENCIA_TECNICA',
    source: rule?.source ?? '',
    observation: rule?.observation ?? '',
    validatedByName: rule?.validatedByName ?? '',
    // Nova versão exige nova validação: a data não é herdada.
    validatedAt: isVersion ? '' : today,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function set<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [field]: value }));
    setError('');
  }

  function validate(): RuleVersionDTO | string {
    if (!isVersion) {
      if (form.target === 'product' && !form.productId) return 'Escolha o produto da regra.';
      if (form.target === 'category' && !form.category) return 'Escolha a categoria da regra.';
    }
    const days = Number(form.shelfLifeDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) return 'O prazo deve ser um número inteiro de 1 a 3650 dias.';
    // Ambiente não tem faixa de temperatura: nada é validado nem enviado (o servidor recusa se vier).
    const ambient = form.storageType === 'AMBIENTE';
    const min = ambient ? null : parseOptionalTemp(form.minTemperature);
    const max = ambient ? null : parseOptionalTemp(form.maxTemperature);
    if (min === undefined || max === undefined) return 'Temperatura mínima e máxima devem ser números entre −50 e 100 °C.';
    if (min !== null && max !== null && min > max) return 'A temperatura mínima não pode ser maior que a máxima.';
    const source = form.source.trim();
    if (source.length < 3 || source.length > 300) return 'Informe a referência ou fonte (3 a 300 caracteres).';
    if (form.observation.trim().length > 500) return 'A observação aceita até 500 caracteres.';
    const name = form.validatedByName.trim();
    if (name.length < 2 || name.length > 100) return 'Informe o responsável pela validação (2 a 100 caracteres).';
    if (!form.validatedAt) return 'Informe a data da validação.';
    if (form.validatedAt > today) return 'A data da validação não pode ser futura.';
    return {
      shelfLifeDays: days,
      ...(ambient ? {} : { minTemperature: min, maxTemperature: max }),
      sourceType: form.sourceType,
      source,
      observation: form.observation.trim() || null,
      validatedByName: name,
      validatedAt: form.validatedAt,
    };
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const result = validate();
    if (typeof result === 'string') { setError(result); return; }
    setSaving(true);
    setError('');
    try {
      if (rule) {
        await ruleApi.newVersion(rule.id, result);
        onSaved(`Nova versão criada (v${rule.version + 1}). A anterior ficou guardada para as etiquetas já geradas.`);
      } else {
        const payload: CreateRuleDTO = {
          ...result,
          storageType: form.storageType,
          ...(form.target === 'product' ? { productId: form.productId } : { category: form.category.trim() }),
        };
        const { data } = await ruleApi.create(payload);
        onSaved('Regra criada.', data.data);
      }
    } catch (err) {
      setError(extractError(err));
      setSaving(false);
    }
  }

  return (
    <Modal title={rule ? `Nova versão — ${targetName(rule)}` : 'Nova regra de validade'} onClose={() => { if (!saving) onClose(); }}>
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {rule ? (
          <div className="flex items-start gap-2.5 notice notice-info p-3 text-xs leading-relaxed">
            <Info className="notice-ico notice-ico-sky" />
            <span>
              Os campos vêm preenchidos com a versão atual (v{rule.version}). Ao salvar, ela é desativada e fica
              guardada: as etiquetas já geradas continuam apontando para o prazo e a fonte que valiam na hora. Registre
              quem validou e a data da nova versão.
            </span>
          </div>
        ) : (
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">Vale para</legend>
            <div className="flex gap-4 text-sm">
              <label className="flex min-h-[2.5rem] items-center gap-2">
                <input type="radio" name="target" className="accent-brand-600" checked={form.target === 'product'} onChange={() => set('target', 'product')} />
                Produto
              </label>
              <label className="flex min-h-[2.5rem] items-center gap-2">
                <input type="radio" name="target" className="accent-brand-600" checked={form.target === 'category'} onChange={() => set('target', 'category')} />
                Categoria
              </label>
            </div>
            {form.target === 'product' ? (
              <select className="input" aria-label="Produto" value={form.productId} onChange={(e) => set('productId', e.target.value)}>
                <option value="">Selecione o produto</option>
                {prefill && !products.some((product) => product.id === prefill.productId) && (
                  <option value={prefill.productId}>{prefill.productLabel}</option>
                )}
                {products.map((product) => <option key={product.id} value={product.id}>{product.name} — {product.brand}</option>)}
              </select>
            ) : (
              <select className="input" aria-label="Categoria" value={form.category} onChange={(e) => set('category', e.target.value)}>
                <option value="">Selecione a categoria</option>
                {categories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            )}
          </fieldset>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Armazenamento" htmlFor="rule-storage">
            <select id="rule-storage" className="input" value={form.storageType} disabled={isVersion} onChange={(e) => set('storageType', e.target.value as StorageType)}>
              <option value="REFRIGERADO">Refrigerado</option>
              <option value="CONGELADO">Congelado</option>
              <option value="AMBIENTE">Ambiente</option>
            </select>
          </Field>
          <Field label="Prazo após a abertura (dias)" htmlFor="rule-days">
            <input id="rule-days" className="input" inputMode="numeric" value={form.shelfLifeDays} onChange={(e) => set('shelfLifeDays', e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Ex.: 3" />
          </Field>
          {form.storageType === 'AMBIENTE' ? (
            <p className="notice px-3 py-2 text-xs font-semibold sm:col-span-2">
              Ambiente não tem faixa de temperatura: a regra vale só pelo prazo.
            </p>
          ) : (
            <>
              <Field label="Temperatura mínima (°C, opcional)" htmlFor="rule-min">
                <input id="rule-min" className="input" inputMode="decimal" value={form.minTemperature} onChange={(e) => set('minTemperature', e.target.value)} placeholder="Ex.: 0" maxLength={6} />
              </Field>
              <Field label="Temperatura máxima (°C, opcional)" htmlFor="rule-max">
                <input id="rule-max" className="input" inputMode="decimal" value={form.maxTemperature} onChange={(e) => set('maxTemperature', e.target.value)} placeholder="Ex.: 5" maxLength={6} />
              </Field>
            </>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Tipo de fonte" htmlFor="rule-source-type">
            <select id="rule-source-type" className="input" value={form.sourceType} onChange={(e) => set('sourceType', e.target.value as RuleSourceType)}>
              {SOURCE_TYPES.map((type) => <option key={type} value={type}>{SOURCE_TYPE_LABEL[type]}</option>)}
            </select>
          </Field>
          <Field label="Referência / fonte" htmlFor="rule-source">
            <input id="rule-source" className="input" value={form.source} maxLength={300} onChange={(e) => set('source', e.target.value)} placeholder="Ex.: rótulo do fabricante, POP-012" />
          </Field>
        </div>

        <Field label="Observação (opcional)" htmlFor="rule-obs">
          <textarea id="rule-obs" className="input min-h-[4.5rem]" maxLength={500} value={form.observation} onChange={(e) => set('observation', e.target.value)} />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Responsável pela validação" htmlFor="rule-validator">
            <input id="rule-validator" className="input" maxLength={100} value={form.validatedByName} onChange={(e) => set('validatedByName', e.target.value)} placeholder="Nome do responsável técnico" />
          </Field>
          <Field label="Data da validação" htmlFor="rule-validated-at">
            <input id="rule-validated-at" type="date" className="input" max={today} value={form.validatedAt} onChange={(e) => set('validatedAt', e.target.value)} />
          </Field>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn btn-outline w-full sm:w-auto" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={saving}>
            {saving ? <Spinner size="sm" className="text-white" /> : isVersion ? 'Salvar nova versão' : 'Criar regra'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-600">{label}</label>
      {children}
    </div>
  );
}

// ── Histórico ─────────────────────────────────────────────
function HistoryDialog({ rule, onClose }: { rule: ShelfLifeRule; onClose: () => void }) {
  const [versions, setVersions] = useState<ShelfLifeRule[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    ruleApi.versions(rule.id)
      .then(({ data }) => { if (active) setVersions(data.data); })
      .catch((err) => { if (active) setError(extractError(err)); });
    return () => { active = false; };
  }, [rule.id]);

  return (
    <Modal title={`Histórico — ${targetName(rule)}`} onClose={onClose}>
      {error ? (
        <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{error}</p>
      ) : !versions ? (
        <InlineLoader text="Carregando versões…" />
      ) : (
        <ol className="space-y-3">
          {versions.map((item) => {
            const range = formatTemperatureRange(item.minTemperature, item.maxTemperature);
            return (
              <li key={item.id} className={cn('rounded-2xl border p-3.5 text-xs', item.active ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-slate-50')}>
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <span className="tag">v{item.version}</span>
                  <span className={cn('badge', item.active ? 'badge-valid' : 'badge-expired')}>{item.active ? 'Em vigor' : 'Substituída ou desativada'}</span>
                  <strong className="text-charcoal-800">{item.shelfLifeDays} {item.shelfLifeDays === 1 ? 'dia' : 'dias'}</strong>
                  <span className="text-slate-500">{STORAGE_LABEL[item.storageType]}{range ? ` · ${range}` : ''}</span>
                </div>
                <p className="break-words text-slate-600">{SOURCE_TYPE_LABEL[item.sourceType]}: {item.source}</p>
                {item.observation && <p className="break-words text-slate-500">Obs.: {item.observation}</p>}
                <p className="mt-1 text-[11px] text-slate-600">
                  {item.validatedByName ? `Validada por ${item.validatedByName}` : 'Responsável pela validação não registrado'}{item.validatedAt ? ` em ${formatBR(item.validatedAt)}` : ''}
                  {item.createdBy ? ` · cadastrada por ${item.createdBy.name}` : ''} · criada em {formatDateTimeBR(item.createdAt)}
                  {item.deactivatedAt ? ` · encerrada em ${formatDateTimeBR(item.deactivatedAt)}` : ''}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </Modal>
  );
}
