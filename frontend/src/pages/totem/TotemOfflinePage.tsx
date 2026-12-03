import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, CalendarDays, CheckCircle2, ClipboardList, PackageOpen, Search, User, X } from 'lucide-react';
import { KeyboardSheet } from '@/components/totem/KeyboardSheet';
import { StorageIcon } from '@/components/ui/StorageIcon';
import { useConfirmOperator } from '@/hooks/useConfirmOperator';
import { useTotemContext } from '@/components/totem/totemContext';
import { useTotemStore } from '@/store/totemStore';
import type { ContingencyCatalogItem, StorageType } from '@/types';
import {
  catalogDays, catalogStorages, enqueue, formatDayMonthTime, isCatalogStale, loadCatalog, responsibleForSync, searchCatalog, usableLots,
  validateOfflineEntry, withQueueLock, type QueuedRecord,
} from '@/utils/contingencyQueue';
import { formatBR, formatDateTimeBR, kitchenDayOf } from '@/utils/date';
import { formatDayMonth } from '@/utils/fefo';
import { holdIdleReturn } from '@/utils/idleHold';
import { newRequestId } from '@/utils/requestId';
import { STORAGE_LABEL, UNREADABLE_LOT, cleanName, dateDraft, formatDateDraft, getOperator, parseDateDraft } from '@/utils/totem';
import { cn } from '@/utils/cn';

type Step = 'produto' | 'armazenamento' | 'validade' | 'confirmar' | 'pronto';
type Sheet = 'busca' | 'validade' | 'nome' | null;

/**
 * "Registrar abertura sem sistema": produto, armazenamento, validade e confirmar, tudo da cópia guardada no aparelho.
 * NÃO faz nenhuma chamada à API e NÃO recarrega a página. Não imprime e não calcula a data de descarte
 * (o cálculo oficial é do servidor, ao receber); a etiqueta continua escrita à mão.
 */
export function TotemOfflinePage() {
  const navigate = useNavigate();
  const { refreshCounts } = useTotemContext();
  const operator = useTotemStore((state) => state.operator);
  const setOperator = useTotemStore((state) => state.setOperator);
  const { guard, sheet: confirmSheet } = useConfirmOperator('O nome fica no registro de contingência.');
  const copy = useMemo(() => loadCatalog(), []);
  const [step, setStep] = useState<Step>('produto');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [product, setProduct] = useState<ContingencyCatalogItem | null>(null);
  const [storage, setStorage] = useState<StorageType | null>(null);
  const [lotId, setLotId] = useState('');
  const [typedExpiry, setTypedExpiry] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<QueuedRecord | null>(null);
  const busy = useRef(false);

  // A tela do código do papel segura a volta automática ao início enquanto estiver aberta.
  useEffect(() => {
    holdIdleReturn(step === 'pronto');
    return () => holdIdleReturn(false);
  }, [step]);

  const items = copy?.items ?? [];
  const categories = useMemo(
    () => Array.from(new Set(items.filter((item) => catalogStorages(item).length > 0).map((item) => item.category).filter((c): c is string => Boolean(c))))
      .sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [items],
  );
  const visible = useMemo(() => searchCatalog(items, search, category), [items, search, category]);
  const today = kitchenDayOf();

  function back() {
    setError('');
    if (step === 'armazenamento') { setStep('produto'); return; }
    if (step === 'validade') { setStep('armazenamento'); return; }
    if (step === 'confirmar') { setStep('validade'); return; }
    navigate('/totem');
  }

  async function save(name: string): Promise<void> {
    const problem = validateOfflineEntry({ product, storage, lotId: lotId || undefined, typedExpiry: typedExpiry || undefined, responsibleName: name }, today);
    if (problem) { setError(problem); return; }
    if (!product || !storage) return;
    const lot = lotId ? product.lots.find((entry) => entry.id === lotId) : undefined;
    const now = new Date();
    const record = await withQueueLock(() => enqueue({
      // O UUID nasce ao confirmar e fica no item da fila: todo reenvio ao servidor usa o mesmo.
      requestId: newRequestId(),
      productId: product.id,
      productName: product.name,
      storageType: storage,
      ...(lot ? { lotId: lot.id } : { lot: UNREADABLE_LOT, originalExpiryDate: typedExpiry }),
      openedAt: now.toISOString(),
      responsibleName: responsibleForSync(name),
      deviceRecordedAt: now.toISOString(),
      packageExpiry: lot ? lot.expiryDate.slice(0, 10) : typedExpiry,
      shelfLifeDays: catalogDays(product, storage) ?? 0,
    }));
    if (!record) {
      setError('Este aparelho não conseguiu guardar o registro. Use só a etiqueta de papel e avise o gerente.');
      return;
    }
    window.dispatchEvent(new Event('totem:queue'));
    refreshCounts();
    setError('');
    setDone(record);
    setStep('pronto');
  }

  async function confirm() {
    setError('');
    const name = getOperator();
    if (cleanName(name).length < 2) { setSheet('nome'); return; }
    if (busy.current) return; // toque repetido não grava duas vezes
    busy.current = true;
    try { await guard(() => save(getOperator())); } finally { busy.current = false; }
  }

  if (!copy || items.every((item) => catalogStorages(item).length === 0)) {
    return (
      <Frame title="Registrar abertura sem sistema" onBack={() => navigate('/totem')} backLabel="Voltar">
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-slate-200 bg-white px-5 py-10 text-center">
          <PackageOpen className="h-14 w-14 text-slate-300" aria-hidden="true" />
          <h2 className="text-2xl font-extrabold">Este aparelho ainda não tem a lista de produtos</h2>
          <p className="max-w-md text-lg text-slate-600">
            A lista é copiada quando o sistema está no ar. Agora, use a etiqueta de papel e entregue a folha ao gerente.
          </p>
        </div>
      </Frame>
    );
  }

  if (step === 'pronto' && done) {
    return (
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 p-3 sm:p-5">
        <div className="flex items-start gap-3 rounded-3xl bg-emerald-50 p-4 text-emerald-900">
          <CheckCircle2 className="h-10 w-10 shrink-0 rounded-md bg-emerald-600 p-2 text-white" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-extrabold sm:text-3xl">Escreva na etiqueta</h1>
            <p className="text-base font-bold">Registro guardado neste aparelho. Ele será enviado quando o sistema voltar.</p>
          </div>
        </div>
        <dl className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 text-xl font-bold sm:p-6 sm:text-2xl">
          <Line label="Produto" value={done.productName} />
          <Line label="Aberto em" value={formatDayMonthTime(done.openedAt)} />
          <Line
            label="Prazo"
            value={`${done.shelfLifeDays} ${done.shelfLifeDays === 1 ? 'dia' : 'dias'} (o dia da abertura conta como dia 1)${done.packageExpiry ? `, ou até a validade da embalagem ${formatDayMonth(done.packageExpiry)}, o que vier primeiro` : ''}`}
          />
          <Line label="Código" value={done.paperRef} mono />
          <Line label="Responsável" value={done.responsibleName} />
        </dl>
        <p className="rounded-2xl bg-amber-50 p-3 text-base font-bold text-amber-900">
          A data de descarte é calculada pelo sistema quando o registro for enviado. Escreva o prazo em dias e o código na etiqueta de papel.
        </p>
        <button type="button" className="btn btn-accent h-16 w-full text-xl font-extrabold" onClick={() => navigate('/totem')}>Pronto</button>
        {confirmSheet}
      </div>
    );
  }

  const stale = isCatalogStale(copy);
  const lots = product ? usableLots(product, today) : [];

  return (
    <Frame
      title={step === 'produto' ? 'Registrar abertura sem sistema' : (product?.name ?? '')}
      subtitle={step === 'produto' ? 'Escolha o produto. Escreva a etiqueta à mão: o registro fica guardado neste aparelho.' : undefined}
      onBack={back}
      backLabel={step === 'produto' ? 'Voltar' : 'Voltar um passo'}
      step={step}
    >
      {error && <p role="alert" className="mb-3 rounded-2xl bg-rose-50 p-3 text-base font-bold text-rose-800 sm:text-lg">{error}</p>}

      {step === 'produto' && (
        <div className="space-y-3">
          <div className="flex gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSheet('busca')}
              className="flex h-14 min-w-0 flex-1 touch-manipulation items-center gap-3 rounded-2xl bg-slate-100 px-4 text-left text-lg font-semibold active:bg-slate-200 sm:h-16 sm:text-xl"
            >
              <Search className="h-6 w-6 shrink-0 text-slate-400" aria-hidden="true" />
              <span className={cn('truncate', search ? 'text-charcoal-800' : 'text-slate-600')}>{search || 'Buscar produto ou marca'}</span>
            </button>
            {search && (
              <button type="button" aria-label="Limpar busca" onClick={() => setSearch('')} className="flex h-14 w-14 shrink-0 touch-manipulation items-center justify-center rounded-2xl bg-slate-100 active:bg-slate-200 sm:h-16 sm:w-16">
                <X className="h-7 w-7" aria-hidden="true" />
              </button>
            )}
          </div>
          {categories.length > 0 && (
            <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:-mx-5 sm:px-5">
              <Chip active={category === ''} onClick={() => setCategory('')}>Todos</Chip>
              {categories.map((name) => <Chip key={name} active={category === name} onClick={() => setCategory(name)}>{name}</Chip>)}
            </div>
          )}
          {visible.length === 0 ? (
            <p className="rounded-3xl border border-slate-200 bg-white p-6 text-center text-lg font-bold text-slate-600">Nenhum produto encontrado.</p>
          ) : (
            <div className="grid gap-3 sm:gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }}>
              {visible.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { setProduct(item); setStorage(null); setLotId(''); setTypedExpiry(''); setError(''); setStep('armazenamento'); }}
                  className="flex min-h-[96px] min-w-0 touch-manipulation flex-col justify-between rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-card active:scale-[0.97]"
                >
                  <span className="line-clamp-3 break-words text-xl font-extrabold leading-tight sm:text-2xl">{item.name}</span>
                  <span className="mt-1 line-clamp-2 break-words text-base font-medium text-slate-600">
                    {[item.brand, item.category].filter(Boolean).join(' · ')}
                  </span>
                </button>
              ))}
            </div>
          )}
          <p className={cn('text-sm font-medium', stale ? 'font-bold text-amber-800' : 'text-slate-600')}>
            Lista copiada em {formatDateTimeBR(new Date(copy.savedAt).toISOString())}.{stale ? ' Cópia antiga: confira os prazos no papel.' : ''}
          </p>
        </div>
      )}

      {step === 'armazenamento' && product && (
        <div className="space-y-3">
          <h2 className="text-xl font-extrabold">Onde está guardado?</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {catalogStorages(product).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => { setStorage(type); setError(''); setStep('validade'); }}
                className="flex min-h-[96px] touch-manipulation flex-col items-center justify-center gap-2 rounded-3xl border border-slate-200 bg-white p-4 text-center shadow-card active:scale-[0.97]"
              >
                <StorageIcon type={type} className="h-10 w-10" />
                <span className="text-2xl font-extrabold">{STORAGE_LABEL[type]}</span>
                <span className="text-lg font-bold text-slate-600">
                  {catalogDays(product, type)} {catalogDays(product, type) === 1 ? 'dia' : 'dias'}
                  {product.ruleValidated?.[type] === false ? ' · sem regra validada' : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 'validade' && product && (
        <div className="space-y-3">
          <h2 className="text-xl font-extrabold">Qual a validade da embalagem?</h2>
          {lots.map((lot) => (
            <button
              key={lot.id}
              type="button"
              onClick={() => { setLotId(lot.id); setTypedExpiry(''); setError(''); setStep('confirmar'); }}
              className="flex min-h-[72px] w-full touch-manipulation items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white px-5 py-3 text-left shadow-card active:scale-[0.99]"
            >
              <span className="text-xl font-extrabold">Lote {lot.code}</span>
              <span className="text-lg font-bold text-slate-600">vence em {formatBR(lot.expiryDate)}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSheet('validade')}
            className="flex min-h-[72px] w-full touch-manipulation items-center justify-center gap-3 rounded-3xl bg-slate-100 px-5 py-3 text-xl font-extrabold active:bg-slate-200"
          >
            <CalendarDays className="h-6 w-6" aria-hidden="true" />
            Digitar a validade da embalagem
          </button>
        </div>
      )}

      {step === 'confirmar' && product && storage && (
        <div className="space-y-3">
          <dl className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 text-lg font-bold sm:p-6 sm:text-xl">
            <Line label="Produto" value={product.name} />
            <Line label="Armazenamento" value={STORAGE_LABEL[storage]} />
            <Line label="Prazo" value={`${catalogDays(product, storage)} dias (o dia da abertura conta como dia 1)`} />
            <Line
              label="Validade da embalagem"
              value={lotId ? `Lote ${product.lots.find((lot) => lot.id === lotId)?.code ?? ''}, vence em ${formatBR(product.lots.find((lot) => lot.id === lotId)?.expiryDate ?? '')}` : formatBR(typedExpiry)}
            />
            <Line label="Responsável" value={operator || 'Informe o responsável'} />
          </dl>
          <button type="button" className="btn btn-accent h-16 w-full text-xl font-extrabold" onClick={() => void confirm()}>
            {operator ? 'Confirmar registro' : 'Informar responsável e confirmar'}
          </button>
          {operator && (
            <button type="button" className="btn btn-outline h-14 w-full gap-2 text-lg" onClick={() => setSheet('nome')}>
              <User className="h-5 w-5" aria-hidden="true" /> Trocar responsável
            </button>
          )}
        </div>
      )}

      {sheet === 'busca' && (
        <KeyboardSheet
          title="Buscar produto"
          hint="A lista filtra enquanto você digita."
          placeholder="Nome ou marca"
          initialValue={search}
          required={false}
          confirmLabel="Ver resultados"
          cancelLabel="Fechar"
          onLiveChange={setSearch}
          onCancel={() => setSheet(null)}
          onConfirm={() => { setSheet(null); }}
        />
      )}

      {sheet === 'validade' && (
        <KeyboardSheet
          title="Validade da embalagem"
          hint="Digite dia, mês e ano impressos na embalagem. Ex.: 25122026"
          placeholder="DD/MM/AAAA"
          initialValue={typedExpiry ? dateDraft(typedExpiry) : ''}
          layout="date"
          maxLength={8}
          displayValue={formatDateDraft}
          confirmLabel="Usar esta validade"
          onCancel={() => setSheet(null)}
          onConfirm={(value) => {
            const expiry = parseDateDraft(value);
            if (!expiry) return 'Digite uma data real: dia, mês e ano.';
            if (expiry < today) return 'A validade da embalagem já passou. Não use este produto.';
            setTypedExpiry(expiry);
            setLotId('');
            setError('');
            setSheet(null);
            setStep('confirmar');
          }}
        />
      )}

      {sheet === 'nome' && (
        <KeyboardSheet
          title="Quem está manipulando?"
          hint="O nome fica no registro e na etiqueta de papel."
          placeholder="Nome"
          capitalize="words"
          maxLength={60}
          confirmLabel="Usar este nome"
          onCancel={() => setSheet(null)}
          onConfirm={(value) => {
            const name = cleanName(value);
            if (name.length < 2) return 'Digite pelo menos 2 letras.';
            setOperator(name);
            setSheet(null);
          }}
        />
      )}
      {confirmSheet}
    </Frame>
  );
}

const STEP_NUMBER: Partial<Record<Step, number>> = { produto: 1, armazenamento: 2, validade: 3, confirmar: 4 };

function Frame({ title, subtitle, onBack, backLabel, step, children }: {
  title: string; subtitle?: string; onBack: () => void; backLabel: string; step?: Step; children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-5xl p-3 sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <button type="button" onClick={onBack} className="btn btn-outline h-14 shrink-0 gap-2 px-4 text-base font-bold sm:h-16 sm:text-lg">
          <ArrowLeft className="h-5 w-5" aria-hidden="true" /> {backLabel}
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-extrabold leading-tight sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-0.5 text-base font-medium text-slate-600">{subtitle}</p>}
          {step && STEP_NUMBER[step] && <p className="mt-0.5 text-sm font-bold text-slate-600">Passo {STEP_NUMBER[step]} de 4</p>}
        </div>
        <ClipboardList className="hidden h-8 w-8 shrink-0 text-slate-300 sm:block" aria-hidden="true" />
      </div>
      {children}
    </div>
  );
}

function Line({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <dt className="text-base font-bold text-slate-600">{label}</dt>
      <dd className={cn('min-w-0 break-words text-right', mono && 'font-mono text-3xl tracking-wider')}>{value}</dd>
    </div>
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
