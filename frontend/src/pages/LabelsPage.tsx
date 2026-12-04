import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { isAxiosError } from 'axios';
import { CalendarDays, Download, RefreshCw, Search, Tag, AlarmClock } from 'lucide-react';
import { labelApi } from '@/services';
import type { CloseLabelResult, Label, LabelExportParams, LabelListParams, LabelStatus, LotSource, SplitResult, StorageType } from '@/types';
import { LabelCard } from '@/components/labels/LabelCard';
import { CloseLabelDialog } from '@/components/labels/CloseLabelDialog';
import { SplitLabelDialog } from '@/components/labels/SplitLabelDialog';
import { CodeLookup } from '@/components/labels/CodeLookup';
import { Modal } from '@/components/ui/Modal';
import { useAuthStore } from '@/store/authStore';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { LoadError } from '@/components/ui/LoadError';
import { InlineLoader, Spinner } from '@/components/ui/Spinner';
import { useToastContext } from '@/components/ui/Toast';
import { useDebounce } from '@/hooks/useDebounce';
import { formatBR } from '@/utils/date';
import { cn } from '@/utils/cn';
import { extractError } from '@/services/api';
import { LOT_SOURCE_OPTIONS, lotSourceText, parseLotSource } from '@/utils/lotSource';
import { printLabel } from '@/utils/printLabel';
import { FilterChips, type FilterOption } from '@/components/ui/FilterChips';

const STORAGE_OPTIONS: FilterOption<StorageType>[] = [
  { value: 'REFRIGERADO', label: 'Refrigerado' },
  { value: 'CONGELADO', label: 'Congelado' },
  { value: 'AMBIENTE', label: 'Ambiente' },
];
const STORAGE_TEXT: Record<StorageType, string> = { REFRIGERADO: 'refrigerado', CONGELADO: 'congelado', AMBIENTE: 'ambiente' };
const STATUS_OPTIONS: FilterOption<LabelStatus>[] = [
  { value: 'ATIVA', label: 'Ativas' },
  { value: 'ENCERRADA', label: 'Encerradas' },
];
const DUE_OPTIONS: FilterOption<'expired' | 'today' | 'upcoming'>[] = [
  { value: 'expired', label: 'Vencidas' },
  { value: 'today', label: 'Vencem hoje' },
  { value: 'upcoming', label: 'Próximas' },
];

export function LabelsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToastContext();
  const [labels, setLabels] = useState<Label[]>([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1, page: 1 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [storageType, setStorageType] = useState<StorageType[]>([]);
  // O painel liga aqui com ?status=ATIVA&due=expired|today|upcoming.
  const [status, setStatus] = useState<LabelStatus | ''>(() => {
    const value = searchParams.get('status');
    return value === 'ATIVA' || value === 'ENCERRADA' ? value : '';
  });
  const [due, setDue] = useState<'expired' | 'today' | 'upcoming' | ''>(() => {
    const value = searchParams.get('due');
    return searchParams.get('status') === 'ATIVA' && (value === 'expired' || value === 'today' || value === 'upcoming') ? value : '';
  });
  const [lotSource, setLotSource] = useState<LotSource | ''>(() => parseLotSource(searchParams.get('lotSource')));
  // Atalho: ativas vencidas ou que vencem hoje (duas consultas, pois o filtro de vencimento é único).
  const [discardToday, setDiscardToday] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [page, setPage] = useState(1);
  const [closing, setClosing] = useState<Label | null>(null);
  const [splitting, setSplitting] = useState<Label | null>(null);
  // Etiqueta aberta pelo campo "Código" (qualquer situação).
  const [found, setFound] = useState<Label | null>(null);
  const [exporting, setExporting] = useState(false);
  const isAdmin = useAuthStore((state) => state.user?.role) === 'ADMIN';
  const debouncedSearch = useDebounce(search, 400);
  // Só a última busca vale: mudar o filtro na página 3 dispara duas buscas e a antiga não pode sobrescrever a nova.
  const labelsRequest = useRef(0);

  useEffect(() => { setPage(1); }, [debouncedSearch, from, to, storageType, status, due, lotSource, discardToday]);

  const fetchLabels = useCallback(async () => {
    const request = ++labelsRequest.current;
    const isCurrent = () => request === labelsRequest.current;
    if (from && to && from > to) {
      setLabels([]);
      setMeta({ total: 0, totalPages: 1, page: 1 });
      setLoadError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const base: LabelListParams = {
        q: debouncedSearch.trim() || undefined,
        from: from || undefined, to: to || undefined,
        storageType: storageType.length ? storageType : undefined,
        lotSource: lotSource || undefined,
      };
      if (discardToday) {
        const [expired, today] = await Promise.all([
          labelApi.list({ ...base, status: 'ATIVA', due: 'expired', page: 1, limit: 100 }),
          labelApi.list({ ...base, status: 'ATIVA', due: 'today', page: 1, limit: 100 }),
        ]);
        if (!isCurrent()) return;
        const merged = [...expired.data.data, ...today.data.data]
          .sort((a, b) => a.discardAt.localeCompare(b.discardAt));
        setLabels(merged);
        setTruncated(expired.data.meta.total > expired.data.data.length || today.data.meta.total > today.data.data.length);
        setMeta({ total: expired.data.meta.total + today.data.meta.total, totalPages: 1, page: 1 });
      } else {
        const { data } = await labelApi.list({
          ...base, page, limit: 20,
          status: status || undefined,
          due: status === 'ATIVA' && due ? due : undefined,
        });
        if (!isCurrent()) return;
        setLabels(data.data);
        setTruncated(false);
        setMeta({ total: data.meta.total, totalPages: data.meta.totalPages, page: data.meta.page });
      }
    } catch (error) {
      if (isCurrent()) setLoadError(extractError(error));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [page, debouncedSearch, from, to, storageType, status, due, lotSource, discardToday, toast]);

  useEffect(() => { void fetchLabels(); }, [fetchLabels]);

  async function reprint(label: Label) {
    try {
      printLabel(label, localStorage.getItem('gastrotag_logo'));
    } catch {
      toast('Não foi possível abrir a impressão. Confira a impressora e tente de novo.', 'error');
      return;
    }
    try {
      await labelApi.registerPrint(label.id);
      toast('Reimpressão registrada com sucesso.', 'success');
      void fetchLabels();
    } catch (error) {
      if (isAxiosError(error) && !error.response) {
        // Sem resposta (rede): a impressão já saiu, o aviso não pode sugerir que nada foi impresso.
        toast('Etiqueta enviada para impressão, mas o registro no histórico falhou. A contagem de impressões pode ficar desatualizada.', 'warning');
      } else {
        // Com resposta (ex.: 409 etiqueta encerrada): o servidor recusou; a etiqueta impressa não vale.
        toast(`${extractError(error)} Não use a etiqueta impressa.`, 'error');
        void fetchLabels();
      }
    }
  }

  function handleClosed(result: CloseLabelResult) {
    setClosing(null);
    const activeChildren = result.meta?.activeChildren ?? [];
    toast(`Etiqueta ${result.data.shortCode} encerrada.`, 'success');
    if (activeChildren.length > 0) {
      toast(
        `Atenção: as filhas ${activeChildren.map((child) => child.shortCode).join(', ')} continuam ativas e precisam ser encerradas separadamente.`,
        'warning',
      );
    }
    void fetchLabels();
  }

  function handleSplit(result: SplitResult, printed: boolean) {
    setSplitting(null);
    const codes = result.children.map((child) => child.shortCode).join(', ');
    toast(
      printed
        ? `${result.children.length} etiqueta(s) criada(s) e enviada(s) para impressão: ${codes}.`
        : `Etiquetas criadas (${codes}), mas a impressão falhou. Use Reimprimir.`,
      printed ? 'success' : 'warning',
    );
    void fetchLabels();
  }

  const hasFilters = Boolean(search || from || to || storageType.length || status || due || lotSource || discardToday);
  const clearFilters = () => {
    setSearch(''); setFrom(''); setTo(''); setStorageType([]); setStatus(''); setDue(''); setLotSource(''); setDiscardToday(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-charcoal-800 tracking-tight">
            Histórico de etiquetas
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium">
            {meta.total} {meta.total === 1 ? 'etiqueta registrada' : 'etiquetas registradas'}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2.5 print:hidden">
          <CodeLookup onFound={setFound} />
          {isAdmin && (
            <button className="btn btn-outline shadow-sm" onClick={() => setExporting(true)}>
              <Download className="w-4 h-4 text-slate-500" />
              <span>Exportar CSV</span>
            </button>
          )}
          <button
            className="btn btn-primary shadow-sm"
            onClick={() => navigate('/products', { state: { etiquetar: true } })}
          >
            <Tag className="w-4 h-4 text-brand-400" />
            <span>Etiquetar um produto</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card p-4 sm:p-5 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4 bg-white">
        <label className="relative xl:col-span-2">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por produto, lote ou código curto..."
            className="input pl-10 text-xs"
          />
        </label>
        <label className="relative">
          <CalendarDays className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="date"
            aria-label="Aberta a partir de"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="input pl-10 text-xs"
          />
          <span aria-hidden="true" className="pointer-events-none absolute -top-2 left-3 bg-white px-1 text-[10px] font-bold uppercase tracking-wide text-slate-600">Aberta a partir de</span>
        </label>
        <label className="relative">
          <CalendarDays className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="date"
            aria-label="Aberta até"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="input pl-10 text-xs"
          />
          <span aria-hidden="true" className="pointer-events-none absolute -top-2 left-3 bg-white px-1 text-[10px] font-bold uppercase tracking-wide text-slate-600">Aberta até</span>
        </label>
        <div className="flex flex-wrap gap-x-6 gap-y-3 md:col-span-2 xl:col-span-4">
          <FilterChips
            label="Armazenamento"
            options={STORAGE_OPTIONS}
            selected={storageType}
            onChange={setStorageType}
          />
          <FilterChips
            label="Situação"
            multiple={false}
            options={STATUS_OPTIONS}
            selected={discardToday ? ['ATIVA'] : status ? [status] : []}
            disabled={discardToday}
            onChange={(next) => { const value = next[0] ?? ''; setStatus(value); if (value !== 'ATIVA') setDue(''); }}
          />
          <FilterChips
            label="Vencimento"
            multiple={false}
            options={DUE_OPTIONS}
            selected={!discardToday && due ? [due] : []}
            disabled={discardToday || status !== 'ATIVA'}
            title={status !== 'ATIVA' ? 'Escolha "Ativas" para filtrar por vencimento' : undefined}
            onChange={(next) => setDue(next[0] ?? '')}
          />
          <FilterChips
            label="Embalagem"
            multiple={false}
            options={LOT_SOURCE_OPTIONS.filter((option): option is FilterOption<LotSource> => option.value !== '')}
            selected={lotSource ? [lotSource] : []}
            onChange={(next) => setLotSource(next[0] ?? '')}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 md:col-span-2 xl:col-span-4 pt-1 print:hidden">
          <button
            type="button"
            aria-pressed={discardToday}
            onClick={() => { setDiscardToday((value) => !value); setStatus(''); setDue(''); }}
            className={cn('btn btn-sm gap-1.5', discardToday ? 'btn-danger' : 'btn-outline')}
          >
            <AlarmClock className="h-3.5 w-3.5" />
            <span>Para descartar hoje</span>
          </button>
          <button
            onClick={() => void fetchLabels()}
            className="btn btn-outline btn-sm gap-1.5"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            <span>Atualizar</span>
          </button>
          {hasFilters && (
            <button
              onClick={clearFilters}
              className="btn btn-ghost btn-sm text-slate-500 hover:text-charcoal-800"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {from && to && from > to && (
        <div className="p-3 rounded-xl bg-rose-50 text-xs font-semibold text-rose-700">
          A data inicial de abertura deve ser anterior ou igual à data final.
        </div>
      )}

      {discardToday && (
        <p className="text-xs font-semibold text-slate-500">
          Etiquetas ativas vencidas ou que vencem hoje, em ordem de descarte.
          {truncated && ' Há mais do que 100 em um dos grupos: aparecem as 100 mais recentes de cada um. Refine a busca para ver as demais.'}
        </p>
      )}

      {/* Label List */}
      {loading && labels.length === 0 ? (
        <InlineLoader text="Carregando etiquetas…" />
      ) : loadError ? (
        <LoadError title="Não foi possível carregar as etiquetas." message={loadError} onRetry={() => void fetchLabels()} />
      ) : labels.length === 0 ? (
        <EmptyState
          icon="🏷"
          title="Nenhuma etiqueta encontrada"
          desc="Nenhum registro corresponde aos filtros selecionados ou nenhuma etiqueta foi gerada ainda."
          action={
            <button className="btn btn-primary" onClick={() => navigate('/products', { state: { etiquetar: true } })}>
              <Tag className="w-4 h-4 text-brand-400" /> Etiquetar um produto
            </button>
          }
        />
      ) : (
        <>
          <div className={cn('space-y-3 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
            {labels.map((label) => (
              <LabelCard
                key={label.id}
                label={label}
                onReprint={() => void reprint(label)}
                onSplit={() => setSplitting(label)}
                onCloseLabel={() => setClosing(label)}
                onSearchCode={setSearch}
              />
            ))}
          </div>
          <Pagination page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}

      {found && (
        <Modal title={`Etiqueta ${found.shortCode}`} onClose={() => setFound(null)} widthClass="max-w-3xl">
          <LabelCard
            label={found}
            onReprint={() => void reprint(found)}
            onSplit={() => { setSplitting(found); setFound(null); }}
            onCloseLabel={() => { setClosing(found); setFound(null); }}
            onSearchCode={(code) => { setSearch(code); setFound(null); }}
          />
        </Modal>
      )}
      {closing && (
        <CloseLabelDialog label={closing} isAdmin={isAdmin} onClose={() => setClosing(null)} onClosed={handleClosed} />
      )}
      {splitting && (
        <SplitLabelDialog parent={splitting} onClose={() => setSplitting(null)} onDone={handleSplit} />
      )}
      {exporting && (
        <ExportDialog
          filters={{
            q: debouncedSearch.trim() || undefined,
            storageType: storageType.length ? storageType : undefined,
            lotSource: lotSource || undefined,
            status: status || undefined,
            due: status === 'ATIVA' && due ? due : undefined,
          }}
          shortcutActive={discardToday}
          openedFrom={from}
          openedTo={to}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  );
}

/** Exporta o CSV com os filtros da lista (menos o período de abertura) e um período de criação. */
function ExportDialog({ filters, shortcutActive, openedFrom, openedTo, onClose }: {
  filters: LabelExportParams; shortcutActive: boolean; openedFrom: string; openedTo: string; onClose: () => void;
}) {
  const { toast } = useToastContext();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invalidRange = Boolean(from && to && from > to);

  const summary = [
    filters.q && `busca “${filters.q}”`,
    [filters.storageType ?? []].flat().map((type) => STORAGE_TEXT[type]).join(' ou '),
    filters.status && (filters.status === 'ATIVA' ? 'ativas' : 'encerradas'),
    lotSourceText(filters.lotSource ?? '') && `embalagem: ${lotSourceText(filters.lotSource ?? '')}`,
    filters.due && { expired: 'vencidas', today: 'vencem hoje', upcoming: 'próximas' }[filters.due],
  ].filter(Boolean).join(' · ');

  async function download() {
    if (busy || invalidRange) return;
    setBusy(true);
    setError('');
    try {
      const { blob, filename } = await labelApi.exportCsv({ ...filters, from: from || undefined, to: to || undefined });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast('Exportação gerada.', 'success');
      onClose();
    } catch (err) {
      setError(extractError(err));
      setBusy(false);
    }
  }

  return (
    <Modal title="Exportar etiquetas (CSV)" onClose={onClose} widthClass="max-w-md" busy={busy}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void download(); }}>
        <p className="text-sm text-slate-500">
          O arquivo usa os filtros atuais da lista{summary ? ` (${summary})` : ' (nenhum filtro ativo)'}. O período abaixo vale para a data de criação da etiqueta.
        </p>
        {(openedFrom || openedTo) && (
          <p role="status" className="notice p-3 text-xs font-semibold">
            O período de abertura da lista ({openedFrom ? formatBR(openedFrom) : 'início'} a {openedTo ? formatBR(openedTo) : 'hoje'}) não entra na exportação: só vale o período de criação abaixo.
          </p>
        )}
        {shortcutActive && (
          <p role="status" className="notice p-3 text-xs font-semibold">
            O atalho “Para descartar hoje” não entra na exportação. Para exportar só vencidas ou de hoje, escolha Ativas e o vencimento.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            Criadas a partir de
            <input type="date" className="input mt-1.5" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            Criadas até
            <input type="date" className="input mt-1.5" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        {invalidRange && <p role="alert" className="text-xs font-semibold text-rose-700">A data inicial deve ser anterior ou igual à final.</p>}
        {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{error}</p>}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy || invalidRange}>
            {busy ? <Spinner size="sm" className="text-white" /> : <Download className="h-4 w-4" />}
            Baixar CSV
          </button>
        </div>
      </form>
    </Modal>
  );
}
