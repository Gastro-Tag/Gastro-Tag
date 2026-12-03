import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { isAxiosError } from 'axios';
import {
  AlarmClock, AlertTriangle, CheckCircle2, ClipboardList, Hash, History, PackageOpen, Printer,
  Refrigerator, RefreshCw, Search, Snowflake, Tag, Thermometer, WifiOff, X,
} from 'lucide-react';
import { labelApi, productApi } from '@/services';
import { extractError } from '@/services/api';
import type { Label, Product } from '@/types';
import { Spinner } from '@/components/ui/Spinner';
import { KeyboardSheet } from '@/components/totem/KeyboardSheet';
import { CodeLookupSheet } from '@/components/totem/CodeLookupSheet';
import { useTotemContext } from '@/components/totem/totemContext';
import { asLabelCode, pendingText, rejectedText } from '@/utils/contingencyQueue';
import { useDueLabels } from '@/hooks/useDueLabels';
import { useKitchenInfo } from '@/hooks/useKitchenInfo';
import { useEquipmentSummary } from '@/hooks/useEquipmentSummary';
import { daysOverdue, formatBR, formatDateTimeBR, kitchenDayOf } from '@/utils/date';
import { diasText, labelExpiredText } from '@/utils/vencimento';
import { printLabel } from '@/utils/printLabel';
import { STORAGE_LABEL, getUsage, normalizeText } from '@/utils/totem';
import { StorageIcon } from '@/components/ui/StorageIcon';
import { cn } from '@/utils/cn';

type Tab = 'nova' | 'ultimas';

/** Sistema fora do ar: o que fazer agora, sem nenhuma chamada à API. */
function OfflineHome({ pending, rejected, onRegister, onRetry }: { pending: number; rejected: number; onRegister: () => void; onRetry: () => Promise<void> }) {
  const [retrying, setRetrying] = useState(false);
  const retry = useCallback(async () => {
    setRetrying(true);
    try { await onRetry(); } finally { setRetrying(false); }
  }, [onRetry]);
  // Uma falha passageira não pode prender o totem aqui: uma chamada leve a cada ~10 s; a primeira resposta OK limpa a faixa.
  useEffect(() => {
    const id = window.setInterval(() => { void onRetry(); }, 10_000);
    return () => window.clearInterval(id);
  }, [onRetry]);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col items-center justify-center gap-5 p-5 text-center">
      <WifiOff className="h-16 w-16 rounded-2xl bg-amber-600 p-3 text-white" aria-hidden="true" />
      <h1 className="text-3xl font-extrabold sm:text-4xl">Sistema fora do ar</h1>
      <p className="text-lg font-medium text-slate-600 sm:text-xl">
        Escreva a etiqueta à mão. O que você abrir fica registrado neste aparelho e sobe sozinho quando o sistema voltar.
      </p>
      <button
        type="button"
        onClick={onRegister}
        className="btn btn-accent h-20 w-full gap-3 text-2xl font-extrabold sm:h-24 sm:text-3xl"
      >
        <ClipboardList className="h-8 w-8" aria-hidden="true" />
        Registrar abertura sem sistema
      </button>
      <button type="button" disabled={retrying} onClick={() => void retry()} className="btn btn-outline h-14 w-full text-lg font-bold">
        {retrying ? 'Tentando…' : 'Tentar de novo'}
      </button>
      {pending > 0 && <p className="text-xl font-extrabold text-slate-800">{pendingText(pending)}</p>}
      {rejected > 0 && <p className="rounded-2xl bg-rose-50 px-4 py-2 text-lg font-extrabold text-rose-800">{rejectedText(rejected)}</p>}
      <p className="text-base font-bold text-amber-800">Não recarregue esta página enquanto o sistema estiver fora do ar. Se ela fechar, use só o papel.</p>
    </div>
  );
}
type Notice = { text: string; tone: 'ok' | 'error' };

export function TotemHomePage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('nova');
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  // Código da etiqueta aberto pela busca única ("Abrir etiqueta XXXXXXXX").
  const [codeOpen, setCodeOpen] = useState<string | null>(null);
  const { offline, pending, rejected } = useTotemContext();
  // Muda depois de encerrar pela folha do código: "Últimas etiquetas" recarrega.
  const [recentKey, setRecentKey] = useState(0);
  const [category, setCategory] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  // Contagem do atalho "Para descartar" (vencidas + hoje); falha de rede não atrapalha a tela.
  const due = useDueLabels(60_000);
  const dueCount = due.meta ? due.meta.counts.expired + due.meta.counts.today : null;
  const dueExpired = (due.meta?.counts.expired ?? 0) > 0;
  // Atalho "Temperaturas": só com o registro ligado; se a leitura da configuração falhar, não aparece.
  const equipment = useEquipmentSummary(60_000);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setProducts(await productApi.listAll());
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Com o sistema fora do ar a tela inicial é outra e não consulta nada; ao voltar, a lista carrega sozinha.
  useEffect(() => { if (!offline) void load(); }, [offline, load]);

  // Inatividade: o shell avisa e a tela volta ao estado inicial.
  useEffect(() => {
    const reset = () => {
      setTab('nova'); setSearch(''); setSearchOpen(false); setCodeOpen(null); setCategory(''); setNotice(null);
    };
    window.addEventListener('totem:idle', reset);
    return () => window.removeEventListener('totem:idle', reset);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Mais usados neste totem primeiro; depois mais etiquetados; só com lote vencido por último.
  const ordered = useMemo(() => {
    const usage = getUsage();
    return [...products].sort((a, b) => {
      const onlyExpiredA = onlyExpired(a) ? 1 : 0;
      const onlyExpiredB = onlyExpired(b) ? 1 : 0;
      if (onlyExpiredA !== onlyExpiredB) return onlyExpiredA - onlyExpiredB;
      const usedA = usage[a.id] ?? 0;
      const usedB = usage[b.id] ?? 0;
      if (usedA !== usedB) return usedB - usedA;
      if (a.labelCount !== b.labelCount) return b.labelCount - a.labelCount;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [products]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter((c): c is string => Boolean(c))))
      .sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [products],
  );

  const visible = useMemo(() => {
    const term = normalizeText(search);
    return ordered.filter((p) => {
      if (category && p.category !== category) return false;
      if (!term) return true;
      return normalizeText(`${p.name} ${p.brand}`).includes(term);
    });
  }, [ordered, search, category]);

  const codeQuery = asLabelCode(search);

  // Sistema fora do ar: o topo e a grade dão lugar a um bloco único (a etiqueta em outro fluxo não é interrompida).
  if (offline) return <OfflineHome pending={pending} rejected={rejected} onRegister={() => navigate('/totem/sem-sistema')} onRetry={due.reload} />;

  return (
    <div className="flex min-h-full flex-col">
      {/* Fixo no topo só quando a tela tem altura de sobra; em telas baixas rola junto com a lista. */}
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-3 pb-3 pt-3 backdrop-blur sm:px-5 sm:pt-4 [@media(max-height:700px)]:static">
        <div className="mx-auto w-full max-w-[1600px]">
        <div className={cn('grid grid-cols-2 gap-2 sm:gap-3', equipment.enabled ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
          <button
            type="button"
            onClick={() => navigate('/totem/descartar')}
            className={cn(
              'flex h-14 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-2xl px-2 text-base font-extrabold leading-tight text-slate-800 transition-colors active:scale-[0.99] sm:col-span-1 sm:h-16 sm:gap-3 sm:text-xl',
              dueCount ? (dueExpired ? 'bg-rose-50 active:bg-rose-100' : 'bg-amber-50 active:bg-amber-100') : 'bg-slate-100 active:bg-slate-200',
            )}
          >
            <AlarmClock className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />
            Para descartar
            {dueCount !== null && (
              <span
                aria-label={`${dueCount} ${dueCount === 1 ? 'etiqueta' : 'etiquetas'}`}
                className={cn('min-w-[2rem] rounded-md px-2 py-0.5 text-base font-extrabold sm:text-lg', dueCount > 0 ? (dueExpired ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800') : 'bg-slate-200 text-slate-600')}
              >
                {dueCount}
              </span>
            )}
          </button>
          {/* A grade de produtos é a tela inicial; "Últimas" abre a lista e toca-se de novo para voltar à grade. */}
          <TabButton active={tab === 'ultimas'} icon={<History className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />} onClick={() => setTab(tab === 'ultimas' ? 'nova' : 'ultimas')}>
            Últimas
          </TabButton>
          {equipment.enabled && (
            <button
              type="button"
              onClick={() => navigate('/totem/temperaturas')}
              className={cn(
                'col-span-2 flex h-14 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-2xl px-2 text-base font-extrabold leading-tight text-slate-800 transition-colors active:scale-[0.99] sm:col-span-1 sm:h-16 sm:gap-3 sm:text-xl',
                equipment.missing ? 'bg-amber-50 active:bg-amber-100' : 'bg-slate-100 active:bg-slate-200',
              )}
            >
              <Thermometer className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />
              Temperaturas
              {equipment.missing !== null && (
                <span
                  aria-label={`${equipment.missing} ${equipment.missing === 1 ? 'equipamento sem leitura hoje' : 'equipamentos sem leitura hoje'}`}
                  className={cn('min-w-[2rem] rounded-md px-2 py-0.5 text-base font-extrabold sm:text-lg', equipment.missing > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600')}
                >
                  {equipment.missing}
                </span>
              )}
            </button>
          )}
        </div>

        {tab === 'nova' && (
          <div className="mt-2 space-y-2 sm:mt-3 sm:space-y-3">
            <div className="flex gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex h-14 min-w-0 flex-1 touch-manipulation items-center gap-3 rounded-2xl bg-slate-100 active:bg-slate-200 px-4 text-left text-lg font-semibold active:scale-[0.99] sm:h-16 sm:px-5 sm:text-xl"
              >
                <Search className="h-6 w-6 shrink-0 text-slate-400" />
                <span className={cn('truncate', search ? 'text-charcoal-800' : 'text-slate-600')}>
                  {search || 'Buscar produto ou código da etiqueta'}
                </span>
              </button>
              {search && (
                <button
                  type="button" aria-label="Limpar busca" onClick={() => setSearch('')}
                  className="flex h-14 w-14 shrink-0 touch-manipulation items-center justify-center rounded-2xl bg-slate-100 active:bg-slate-200 active:scale-95 sm:h-16 sm:w-16"
                >
                  <X className="h-7 w-7" />
                </button>
              )}
              <button
                type="button" aria-label="Atualizar lista" onClick={() => void load()}
                className="flex h-14 w-14 shrink-0 touch-manipulation items-center justify-center rounded-2xl bg-slate-100 active:bg-slate-200 active:scale-95 sm:h-16 sm:w-16"
              >
                <RefreshCw className={cn('h-6 w-6', loading && 'animate-spin')} />
              </button>
            </div>

            {categories.length > 0 && (
              <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:-mx-5 sm:px-5">
                <Chip active={category === ''} onClick={() => setCategory('')}>Todos</Chip>
                {categories.map((name) => (
                  <Chip key={name} active={category === name} onClick={() => setCategory(name)}>{name}</Chip>
                ))}
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={cn(
            'mx-3 mt-3 flex items-start gap-3 rounded-2xl p-3 text-base font-bold sm:mx-5 sm:mt-4 sm:p-4 sm:text-lg',
            notice.tone === 'ok'
              ? 'bg-emerald-50 text-emerald-900'
              : 'bg-rose-50 text-rose-800',
          )}
        >
          {notice.tone === 'ok' ? <CheckCircle2 className="h-9 w-9 shrink-0 rounded-md bg-emerald-600 p-2 text-white" /> : <AlertTriangle className="h-9 w-9 shrink-0 rounded-md bg-rose-600 p-2 text-white" />}
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)} className="-m-1 flex h-12 w-12 shrink-0 items-center justify-center">
            <X className="h-6 w-6" />
          </button>
        </div>
      )}

      <div className="mx-auto w-full max-w-[1600px] flex-1 p-3 sm:p-5">
        {tab === 'nova' && codeQuery && (
          <button
            type="button"
            onClick={() => setCodeOpen(codeQuery)}
            className="mb-3 flex min-h-[72px] w-full touch-manipulation items-center justify-center gap-3 rounded-3xl bg-charcoal-800 px-4 py-3 text-xl font-extrabold text-white shadow active:scale-[0.99] sm:mb-4 sm:text-2xl"
          >
            <Hash className="h-7 w-7 shrink-0" aria-hidden="true" />
            Abrir etiqueta <span className="font-mono tracking-wider">{codeQuery}</span>
          </button>
        )}
        {tab === 'nova' ? (
          loading ? (
            <div className="flex h-64 items-center justify-center"><Spinner size="lg" /></div>
          ) : error ? (
            <EmptyBlock
              icon={<AlertTriangle className="h-14 w-14 text-rose-500" />}
              title="Não foi possível carregar os produtos"
              text={error}
              action={<button type="button" className="btn btn-accent h-16 px-10 text-xl" onClick={() => void load()}>Tentar de novo</button>}
            />
          ) : visible.length === 0 ? (
            <EmptyBlock
              icon={<PackageOpen className="h-14 w-14 text-slate-300" />}
              title="Nenhum produto encontrado"
              text={search ? `Nada para “${search}”.` : 'Cadastre produtos no painel administrativo.'}
              action={search || category ? (
                <button type="button" className="btn btn-outline h-16 px-10 text-xl" onClick={() => { setSearch(''); setCategory(''); }}>
                  Limpar filtros
                </button>
              ) : undefined}
            />
          ) : (
            <div className="grid gap-3 sm:gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }}>
              {visible.map((product) => (
                <ProductTile key={product.id} product={product} onPress={() => navigate(`/totem/etiqueta/${product.id}`, { state: { flowStart: performance.now() } })} />
              ))}
            </div>
          )
        ) : (
          <RecentLabels key={recentKey} onNotice={setNotice} />
        )}
      </div>

      {codeOpen && <CodeLookupSheet code={codeOpen} onClose={() => setCodeOpen(null)} onClosedLabel={() => { void due.reload(); setRecentKey((n) => n + 1); }} />}

      {searchOpen && (
        <KeyboardSheet
          title="Buscar produto ou código da etiqueta"
          hint="A lista filtra enquanto você digita. Para abrir uma etiqueta, digite o código (8 letras e números)."
          placeholder="Nome, marca ou código"
          initialValue={search}
          required={false}
          confirmLabel="Ver resultados"
          cancelLabel="Fechar"
          onLiveChange={setSearch}
          onCancel={() => setSearchOpen(false)}
          onConfirm={() => { setSearchOpen(false); }}
        />
      )}
    </div>
  );
}

// ── Peças ─────────────────────────────────────────────────
function TabButton({ active, icon, onClick, children }: {
  active: boolean; icon: React.ReactNode; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex h-14 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-2xl px-2 text-base font-extrabold leading-tight transition-colors active:scale-[0.99] sm:h-16 sm:gap-3 sm:text-xl',
        active ? 'bg-charcoal-800 text-white shadow' : 'bg-slate-100 text-slate-700',
      )}
    >
      {icon}{children}
    </button>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-12 shrink-0 touch-manipulation whitespace-nowrap rounded-full px-5 text-base font-bold active:scale-95 sm:h-14 sm:px-6 sm:text-lg',
        active ? 'bg-brand-600 text-white shadow' : 'bg-slate-100 text-slate-700',
      )}
    >
      {children}
    </button>
  );
}

function onlyExpired(product: Product): boolean {
  return product.computedStatus === 'expired' && product.nextExpiryDate === null;
}

function ProductTile({ product, onPress }: { product: Product; onPress: () => void }) {
  const expired = product.computedStatus === 'expired';
  const expiring = product.computedStatus === 'expiring';
  return (
    <button
      type="button"
      onClick={onPress}
      className={cn(
        'flex min-h-[120px] min-w-0 touch-manipulation flex-col justify-between rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-card transition-transform active:scale-[0.97] sm:min-h-[148px] sm:p-5',
      )}
    >
      <div>
        <div className={cn('line-clamp-3 break-words text-xl font-extrabold leading-tight sm:text-2xl', expired && 'text-rose-700')}>
          {product.name}
        </div>
        <div className="mt-1 line-clamp-2 break-words text-base font-medium text-slate-600">
          {product.brand}{product.category ? ` · ${product.category}` : ''}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {/* Ícone + texto curto: o ícone sozinho não diz qual armazenamento o produto aceita. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold text-slate-600">
          {product.daysValidRefrigerated > 0 && <span className="inline-flex items-center gap-1"><Refrigerator className="h-5 w-5 text-sky-600" aria-hidden="true" />Refrig.</span>}
          {product.daysValidFrozen > 0 && <span className="inline-flex items-center gap-1"><Snowflake className="h-5 w-5 text-indigo-600" aria-hidden="true" />Congel.</span>}
          {(product.daysValidAmbient ?? 0) > 0 && <span className="inline-flex items-center gap-1"><StorageIcon type="AMBIENTE" className="h-5 w-5" />Ambiente</span>}
        </div>
        {expired && (
          <span className="rounded-md bg-rose-50 px-2.5 py-1 text-sm font-bold text-rose-700">
            Lote vencido
          </span>
        )}
        {expiring && (
          <span className="rounded-md bg-amber-50 px-2.5 py-1 text-sm font-bold text-amber-800">
            {product.daysUntilExpiry === 0 ? 'Lote vence hoje' : `Lote vence em ${diasText(product.daysUntilExpiry ?? 0)}`}
          </span>
        )}
      </div>
    </button>
  );
}

function EmptyBlock({ icon, title, text, action }: {
  icon: React.ReactNode; title: string; text: string; action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-slate-200 bg-white px-5 py-10 text-center sm:px-6 sm:py-16">
      {icon}
      <h2 className="text-2xl font-extrabold">{title}</h2>
      <p className="max-w-md text-lg text-slate-600">{text}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// ── Últimas etiquetas / reimpressão ───────────────────────
function RecentLabels({ onNotice }: { onNotice: (notice: Notice) => void }) {
  const navigate = useNavigate();
  const [labels, setLabels] = useState<Label[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const kitchen = useKitchenInfo();
  const today = kitchen?.kitchenToday ?? kitchenDayOf();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await labelApi.list({ page: 1, limit: 15, status: 'ATIVA' });
      setLabels(data.data);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function reprint(label: Label) {
    if (busyId) return;
    setBusyId(label.id);
    try {
      try {
        printLabel(label, localStorage.getItem('gastrotag_logo'));
      } catch {
        onNotice({ tone: 'error', text: 'Não foi possível abrir a impressão. Confira a impressora e tente de novo.' });
        return;
      }
      try {
        await labelApi.registerPrint(label.id);
        onNotice({ tone: 'ok', text: 'Etiqueta reimpressa e registrada no histórico.' });
        void load();
      } catch (err) {
        if (isAxiosError(err) && !err.response) {
          // Sem resposta (rede): a impressão já saiu, o aviso não pode sugerir que nada foi impresso.
          onNotice({ tone: 'error', text: 'Etiqueta enviada para impressão, mas o registro no histórico falhou (sem rede?). A contagem de impressões pode ficar desatualizada.' });
        } else {
          // Com resposta (ex.: 409 etiqueta encerrada): o servidor recusou; a etiqueta impressa não vale.
          onNotice({ tone: 'error', text: `${extractError(err)} Não use a etiqueta impressa.` });
          void load();
        }
      }
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <div className="flex h-64 items-center justify-center"><Spinner size="lg" /></div>;
  if (error) {
    return (
      <EmptyBlock
        icon={<AlertTriangle className="h-14 w-14 text-rose-500" />}
        title="Não foi possível carregar"
        text={error}
        action={<button type="button" className="btn btn-accent h-16 px-10 text-xl" onClick={() => void load()}>Tentar de novo</button>}
      />
    );
  }
  if (labels.length === 0) {
    return (
      <EmptyBlock
        icon={<Tag className="h-14 w-14 text-slate-300" />}
        title="Nenhuma etiqueta ativa"
        text="As etiquetas ativas aparecem aqui para reimpressão. As já encerradas ficam no histórico do painel."
      />
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-3">
      {labels.map((label) => {
        const daysPast = daysOverdue(label.discardAt, today);
        const expired = daysPast > 0;
        return (
        <div key={label.id} className="flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-card sm:flex-row sm:items-center sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 break-words text-xl font-extrabold sm:text-2xl">{label.productName ?? label.product?.name ?? '—'}</div>
            <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-base font-medium text-slate-600">
              <span>Cód. <strong className="font-mono text-charcoal-800">{label.shortCode}</strong></span>
              <span>Lote <strong className="text-charcoal-800">{label.lot}</strong></span>
              <span>{STORAGE_LABEL[label.storageType]}</span>
              <span>Descarte <strong className={expired ? 'text-rose-700' : 'text-brand-700'}>{formatBR(label.discardAt)}</strong></span>
              <span>{formatDateTimeBR(label.createdAt)}</span>
            </div>
            {expired && (
              <div className="mt-2 inline-block rounded-md bg-rose-50 px-2.5 py-1 text-base font-bold text-rose-700">{labelExpiredText(daysPast)}</div>
            )}
          </div>
          {expired ? (
            <button
              type="button"
              onClick={() => navigate('/totem/descartar')}
              className="btn btn-danger h-14 w-full shrink-0 gap-2 px-6 text-lg font-extrabold sm:h-16 sm:w-auto"
            >
              <AlarmClock className="h-6 w-6" />
              Ver em Para descartar
            </button>
          ) : (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void reprint(label)}
              className="btn btn-primary h-14 w-full shrink-0 gap-2 px-6 text-lg font-extrabold sm:h-16 sm:w-auto"
            >
              {busyId === label.id ? <Spinner size="sm" className="text-white" /> : <Printer className="h-6 w-6" />}
              Reimprimir
            </button>
          )}
        </div>
        );
      })}
    </div>
  );
}
