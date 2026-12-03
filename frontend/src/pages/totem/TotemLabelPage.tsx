import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import {
  AlertTriangle, ArrowLeft, CalendarDays, Check, CheckCircle2, Hash, Minus, Plus,
  Printer, Scissors, Thermometer, User,
} from 'lucide-react';
import { StorageIcon } from '@/components/ui/StorageIcon';
import { labelApi, productApi } from '@/services';
import { extractError, extractErrorCode, isNetworkFailure } from '@/services/api';
import { RULE_REQUIRED_CODE } from '@/utils/semRegra';
import { previewBannerText, previewCardText } from '@/utils/previewError';
import { expiryWarningText, needsExpiryConfirmation } from '@/utils/expiryWarning';
import type { ExpirySource, Label, LabelPreview, Product, ProductLot, StorageType, TemperatureSource } from '@/types';
import { Spinner } from '@/components/ui/Spinner';
import { KeyboardSheet } from '@/components/totem/KeyboardSheet';
import { useTotemStore } from '@/store/totemStore';
import { formatBR } from '@/utils/date';
import { expiresInText, firstToUseLotIds } from '@/utils/useFirst';
import { printLabel } from '@/utils/printLabel';
import {
  DEFAULT_TEMP, STORAGE_LABEL, UNREADABLE_LOT, dateDraft, formatDateDraft,
  getHandlerToken, getLastStorage, getOperator, parseDateDraft, printBlockReason, printStep, rememberChoices, storagesOf, weekdayShort,
} from '@/utils/totem';
import { formatTemperature, formatTemperatureShort, formatTemperatureRange, hasTemperature, parseTemperature, resolveTemperatureSource, temperatureDraft, temperaturePayload } from '@/utils/temperature';
import { elapsedFlowMs, flowStartFromState } from '@/utils/flowTime';
import { FefoNotice } from '@/components/labels/FefoNotice';
import { useActiveByProduct } from '@/hooks/useActiveByProduct';
import { newLabelWarning } from '@/utils/fefo';
import { cn } from '@/utils/cn';
import { LabelTemplateStatus } from '@/components/labels/LabelTemplateStatus';
import { createRequestKeeper } from '@/utils/requestId';
import { isHandlerInvalid } from '@/utils/handler';
import { useConfirmOperator } from '@/hooks/useConfirmOperator';
import { useIdleDraft } from '@/hooks/useIdleDraft';
import { useFooterHeight } from '@/hooks/useFooterHeight';
import { flowMsUnlessWarned } from '@/utils/idleDraft';
import { diasText } from '@/utils/vencimento';

const SUCCESS_SECONDS = 10;

/** Queda de rede ao abrir o produto: o papel; o gerente lança depois nos registros de contingência. */
const OFFLINE_PAPER_TEXT = 'Use a etiqueta de papel e entregue a folha ao gerente para lançar nos registros de contingência quando a rede voltar.';
const MAX_COPIES = 9;

type PreviewState =
  | { status: 'loading' }
  | { status: 'ok'; data: LabelPreview }
  | { status: 'error'; message: string; code?: string; network?: boolean };

type Sheet = 'lot' | 'temp' | 'expiry' | null;
type Done = { label: Label; printed: boolean };

function logo(): string | null {
  return localStorage.getItem('gastrotag_logo');
}

export function TotemLabelPage() {
  const [footerRef, footerHeight] = useFooterHeight();
  const { productId = '' } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Início do fluxo: o toque no produto (passado pela lista). Sem ele (link direto, recarga) o tempo não é enviado.
  const flowStart = useRef(flowStartFromState(location.state));
  const { operator, operatorSheetOpen, openOperatorSheet, syncOperator, invalidateOperator } = useTotemStore();
  const { guard, sheet: confirmSheet } = useConfirmOperator(undefined, {
    // O tempo da pergunta "Você é X?" não conta no fluxo: avança o início pelo tempo da folha.
    onPaused: (ms) => { if (flowStart.current !== undefined) flowStart.current += ms; },
  });

  // Consome o state: voltar/avançar e recarregar não reaproveitam o início.
  useEffect(() => {
    if (location.state != null) navigate(location.pathname, { replace: true, state: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Identificar o operador (PIN/nome) não conta no tempo: ao fechar a folha com sucesso, o relógio recomeça.
  const sheetWasOpen = useRef(false);
  useEffect(() => {
    if (operatorSheetOpen) { sheetWasOpen.current = true; return; }
    if (sheetWasOpen.current) {
      sheetWasOpen.current = false;
      if (operator && flowStart.current !== undefined) flowStart.current = performance.now();
    }
  }, [operatorSheetOpen, operator]);

  const [product, setProduct] = useState<Product | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadOffline, setLoadOffline] = useState(false);
  const [storage, setStorage] = useState<StorageType | null>(null);
  // Aviso FEFO: só informa, não muda o número de toques; se o GET falhar, nada aparece.
  const activeLabels = useActiveByProduct(storage ? productId : null, storage);
  // Só vale a temperatura que o operador confirmou NESTA etiqueta. O valor de DEFAULT_TEMP é apenas sugestão
  // e a tela é remontada a cada etiqueta, então a próxima sempre pede a confirmação de novo.
  const [temps, setTemps] = useState<Partial<Record<StorageType, number>>>({});
  const [tempSources, setTempSources] = useState<Partial<Record<StorageType, TemperatureSource>>>({});
  // O operador tocou no teclado enquanto a janela de temperatura estava aberta.
  const tempEdited = useRef(false);
  // Lote cadastrado ou validade digitada a partir da embalagem em mãos.
  const [source, setSource] = useState<ExpirySource | null>(null);
  const [packageExpiry, setPackageExpiry] = useState('');
  const [lot, setLot] = useState('');
  const [copies, setCopies] = useState(1);
  const [previews, setPreviews] = useState<Partial<Record<StorageType, PreviewState>>>({});
  const [sheet, setSheet] = useState<Sheet>(null);
  const [expiryConfirmed, setExpiryConfirmed] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [seconds, setSeconds] = useState(SUCCESS_SECONDS);
  const lock = useRef(false);
  const [requests] = useState(() => createRequestKeeper('gastrotag:requestId:totem-label'));

  // Produto + armazenamento do último uso. Com mais de um lote, quem está com a embalagem escolhe.
  useEffect(() => {
    let active = true;
    productApi.getById(productId)
      .then(({ data }) => {
        if (!active) return;
        const loaded = data.data;
        setProduct(loaded);
        const lots = usableLots(loaded);
        setSource(lots.length === 1 && !lots[0].needsReview ? { lotId: lots[0].id } : null);
        const options = storagesOf(loaded);
        const last = getLastStorage(loaded.id);
        setStorage(last && options.includes(last) ? last : options[0]);
      })
      .catch((err) => {
        if (!active) return;
        setLoadOffline(isNetworkFailure(err));
        setLoadError(extractError(err));
      });
    return () => { active = false; };
  }, [productId]);

  // Sem responsável no turno: pede antes de o operador chegar no botão.
  useEffect(() => {
    if (product && !operator) openOperatorSheet();
  }, [product, operator, openOperatorSheet]);

  const options = useMemo(() => (product ? storagesOf(product) : []), [product]);

  const lots = useMemo(() => (product ? usableLots(product) : []), [product]);
  // O SEM-LOTE (needsReview) tem validade provisória: não entra no selo nem mostra os dias.
  const firstToUse = useMemo(() => firstToUseLotIds(lots.filter((item) => !item.needsReview)), [lots]);
  const expiredLots = useMemo(() => (product?.lots ?? []).filter((item) => item.computedStatus === 'expired' && !item.needsReview), [product]);

  // Pré-cálculo de cada armazenamento. A regra, o teto e a data de hoje são do servidor.
  useEffect(() => {
    if (!product) return;
    if (!source) { setPreviews({}); return; }
    let active = true;
    for (const type of options) {
      setPreviews((current) => ({ ...current, [type]: { status: 'loading' } }));
      labelApi.preview({ ...source, productId: product.id, storageType: type, storageTemperature: hasTemperature(type) ? temps[type] : undefined })
        .then(({ data }) => {
          if (!active) return;
          setPreviews((current) => ({ ...current, [type]: { status: 'ok', data: data.data } }));
        })
        .catch((err) => {
          if (active) setPreviews((current) => ({ ...current, [type]: { status: 'error', message: extractError(err), code: extractErrorCode(err), network: isNetworkFailure(err) } }));
        });
    }
    return () => { active = false; };
  }, [product, options, source, temps.REFRIGERADO, temps.CONGELADO]); // eslint-disable-line react-hooks/exhaustive-deps

  // Contagem regressiva para voltar ao início depois de imprimir.
  useEffect(() => {
    if (!done?.printed) return;
    const timer = window.setInterval(() => setSeconds((value) => value - 1), 1_000);
    return () => window.clearInterval(timer);
  }, [done]);

  useEffect(() => {
    if (done?.printed && seconds <= 0) navigate('/totem', { replace: true });
  }, [done, seconds, navigate]);

  const selectedPreview = storage ? previews[storage] : undefined;
  const isPackage = Boolean(source?.originalExpiryDate);
  const lotReady = !isPackage || Boolean(lot.trim());
  const confirmedTemp = storage ? temps[storage] : undefined;
  const needsTemp = hasTemperature(storage);
  // Ambiente nunca fica "esperando temperatura": o botão já é IMPRIMIR.
  const tempPending = storage !== null && printStep(storage, confirmedTemp) === 'temperatura';
  const expiryWarning = selectedPreview?.status === 'ok' ? selectedPreview.data.expiryWarning ?? null : null;
  const typedExpiry = selectedPreview?.status === 'ok' ? selectedPreview.data.originalExpiryDate : '';
  const expiryPending = needsExpiryConfirmation(expiryWarning, `${productId}|${typedExpiry}`, expiryConfirmed);
  const canPrint = Boolean(product && storage && selectedPreview?.status === 'ok' && !submitting && !expiryPending);
  // Botão apagado: a 2ª linha diz o que falta (S5).
  const blockReason = printBlockReason({
    hasSource: Boolean(source),
    preview: selectedPreview?.status === 'ok' ? 'ok' : selectedPreview?.status === 'error' ? 'error' : 'loading',
    ruleRequired: selectedPreview?.status === 'error' && selectedPreview.code === RULE_REQUIRED_CODE,
    expiryPending,
    submitting,
  });
  // Dados que a volta ao início apagaria: o totem pergunta "Ainda está aí?" antes (S2).
  useIdleDraft(!done && Boolean(packageExpiry || lot.trim() || temps.REFRIGERADO !== undefined || temps.CONGELADO !== undefined));

  async function registerPrints(label: Label, count: number) {
    try {
      for (let i = 0; i < count; i++) await labelApi.registerPrint(label.id);
    } catch {
      /* o contador é secundário: a etiqueta já está salva e impressa */
    }
  }

  async function handlePrint(confirmed = false) {
    if (lock.current || !product || !storage) return;
    // Lê de novo no toque: o turno pode ter expirado desde a última sincronização.
    const responsible = getOperator();
    if (!responsible) { syncOperator(); openOperatorSheet(); return; }
    if (!source || selectedPreview?.status !== 'ok' || expiryPending) return;
    // Sem lote (Outra embalagem): abre a folha do lote em vez de deixar o botão mudo.
    if (!lotReady) { setSheet('lot'); return; }
    // Imprimir só depois de o operador confirmar a temperatura no teclado numérico.
    // Ambiente não tem teclado de temperatura: imprime direto.
    const temperature = temps[storage];
    if (printStep(storage, temperature) === 'temperatura') { setSheet('temp'); return; }
    // Responsável salvo de antes de uma parada: pergunta "Você é X?" e, no "Sim", segue sem novo toque.
    if (!confirmed) { void guard(() => void handlePrint(true)); return; }

    lock.current = true;
    setSubmitting(true);
    setSubmitError('');
    let created: Label | null = null;
    try {
      const payload = {
        ...source,
        productId: product.id,
        lot: isPackage ? lot.trim() : undefined,
        responsibleName: responsible,
        storageType: storage,
        ...(hasTemperature(storage) && temperature !== undefined ? { storageTemperature: temperature } : {}),
      };
      // Se o "Ainda está aí?" apareceu nesta etiqueta, o tempo parado distorceria a mediana: não envia.
      const flowMs = flowMsUnlessWarned(elapsedFlowMs(flowStart.current, performance.now()));
      // Com PIN confirmado o servidor usa o nome do operador do token; sem ele vale o nome digitado.
      const handlerToken = getHandlerToken() || undefined;
      const { data } = await labelApi.create({ ...payload, handlerToken, flowMs, ...temperaturePayload(storage, temperature, tempSources[storage]), requestId: requests.idFor(payload) });
      const label: Label = data.data;
      created = label;
      requests.reset(); // a próxima etiqueta, mesmo igual, é outro pedido
      rememberChoices(product.id, storage);
      printLabel(label, logo(), copies);
      await registerPrints(label, copies);
      setSeconds(SUCCESS_SECONDS);
      setDone({ label, printed: true });
    } catch (err) {
      if (created) {
        setDone({ label: created, printed: false });
      } else {
        if (isHandlerInvalid(err)) invalidateOperator(); // limpa o operador e pede o PIN de novo
        setSubmitError(extractError(err));
      }
    } finally {
      lock.current = false;
      setSubmitting(false);
    }
  }

  async function handleReprint() {
    if (lock.current || !done) return;
    lock.current = true;
    setSubmitting(true);
    try {
      printLabel(done.label, logo(), copies);
      await registerPrints(done.label, copies);
      setSeconds(SUCCESS_SECONDS);
      setDone({ label: done.label, printed: true });
    } catch (err) {
      setSubmitError(extractError(err));
      setDone({ label: done.label, printed: false });
    } finally {
      lock.current = false;
      setSubmitting(false);
    }
  }

  // ── Estados de tela ────────────────────────────────────
  if (loadError) {
    return (
      <Centered>
        <AlertTriangle className="h-16 w-16 text-rose-500" />
        <h1 className="text-2xl font-extrabold sm:text-3xl">{loadOffline ? 'Sem conexão' : 'Produto indisponível'}</h1>
        <p className="max-w-md text-lg text-slate-600 sm:text-xl">{loadOffline ? OFFLINE_PAPER_TEXT : loadError}</p>
        <button type="button" className="btn btn-primary h-16 px-10 text-xl" onClick={() => navigate('/totem', { replace: true })}>
          Voltar ao início
        </button>
      </Centered>
    );
  }

  if (!product || !storage) {
    return <div className="flex h-full min-h-[50vh] items-center justify-center"><Spinner size="lg" /></div>;
  }

  if (done) {
    const { label, printed } = done;
    return (
      <Centered>
        {printed ? (
          <CheckCircle2 className="h-16 w-16 text-emerald-500 sm:h-24 sm:w-24 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:w-12" />
        ) : (
          <AlertTriangle className="h-16 w-16 text-amber-500 sm:h-24 sm:w-24 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:w-12" />
        )}
        <h1 className="text-2xl font-extrabold sm:text-4xl">
          {printed ? 'Etiqueta enviada para impressão' : 'Etiqueta salva, mas a impressão falhou'}
        </h1>
        <div className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-4 text-left shadow-card sm:p-6">
          <div className="break-words text-xl font-extrabold sm:text-2xl">{label.productName ?? product.name}</div>
          <div className="mt-1 break-words text-base font-medium text-slate-600 sm:text-lg">
            {STORAGE_LABEL[label.storageType]} · Lote {label.lot} · Cód. {label.shortCode}
          </div>
          <div className="mt-3 rounded-2xl bg-brand-600 px-4 py-3 text-white sm:mt-4 sm:px-5 sm:py-4">
            <div className="text-sm font-bold uppercase tracking-wider opacity-90">Descartar em</div>
            <div className="text-3xl font-extrabold sm:text-4xl">{formatBR(label.discardAt)}</div>
          </div>
        </div>
        {submitError && <p className="text-lg font-semibold text-rose-600">{submitError}</p>}
        <div className="flex w-full max-w-xl gap-3">
          <button
            type="button" disabled={submitting} onClick={() => void handleReprint()}
            className="btn btn-outline h-16 flex-1 gap-2 text-lg font-extrabold sm:h-20 sm:text-xl"
          >
            {submitting ? <Spinner size="sm" /> : <Printer className="h-6 w-6" />}
            {printed ? 'Reimprimir' : 'Tentar imprimir'}
          </button>
          <button
            type="button" onClick={() => navigate('/totem', { replace: true })}
            className="btn btn-accent h-16 flex-1 text-lg font-extrabold sm:h-20 sm:text-xl"
          >
            Concluir
          </button>
        </div>
        {printed && <p className="text-base font-medium text-slate-600">Voltando ao início em {Math.max(seconds, 0)}s</p>}
      </Centered>
    );
  }

  const bannerText = previewBannerText(selectedPreview?.status === 'error' ? selectedPreview : null);
  const discardText = selectedPreview?.status === 'ok'
    ? `${weekdayShort(selectedPreview.data.discardAt)}, ${formatBR(selectedPreview.data.discardAt)}`
    : '';

  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-3 p-3 sm:gap-5 sm:p-5">
      <div className="flex items-start gap-3 sm:gap-4">
        <button
          type="button" aria-label="Voltar" onClick={() => navigate('/totem')}
          className="flex h-14 w-14 shrink-0 touch-manipulation items-center justify-center rounded-2xl bg-slate-100 active:bg-slate-200 active:scale-95 sm:h-20 sm:w-20"
        >
          <ArrowLeft className="h-7 w-7 sm:h-9 sm:w-9" />
        </button>
        <div className="min-w-0 flex-1 pt-0.5 sm:pt-1">
          <h1 className="line-clamp-4 break-words text-2xl font-extrabold leading-tight sm:line-clamp-3 sm:text-4xl">{product.name}</h1>
          <p className="mt-1 line-clamp-2 break-words text-base font-medium text-slate-600 sm:text-xl">
            {product.brand}{product.category ? ` · ${product.category}` : ''}
          </p>
        </div>
        <button
          type="button" aria-label="Dividir uma etiqueta"
          onClick={() => navigate(`/totem/etiqueta/${product.id}/dividir`)}
          className="flex h-14 shrink-0 touch-manipulation items-center justify-center gap-2 rounded-2xl bg-slate-100 active:bg-slate-200 px-3 text-base font-bold text-slate-700 active:scale-95 sm:h-20 sm:px-5 sm:text-xl"
        >
          <Scissors className="h-6 w-6 sm:h-8 sm:w-8" />
          <span className="hidden sm:inline">Dividir uma etiqueta</span>
          <span className="sm:hidden">Dividir</span>
        </button>
      </div>

      {expiredLots.length > 0 && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-rose-50 p-3 text-base font-bold text-rose-800 sm:p-4 sm:text-lg">
          <AlertTriangle className="h-9 w-9 shrink-0 rounded-md bg-rose-600 p-2 text-white" />
          <span className="min-w-0 break-words">
            {expiredLots.map((item) => `Lote ${item.code} vencido em ${formatBR(item.expiryDate)}`).join('; ')}. Não use: descarte.
          </span>
        </div>
      )}

      {activeLabels && storage && <FefoNotice large text={newLabelWarning(activeLabels.items, storage, activeLabels.total)} />}

      {/* A validade é a da embalagem em mãos: com vários lotes, nada vem marcado. */}
      <section className="rounded-3xl border border-slate-200 bg-white p-3 sm:p-4">
        <h2 className="mb-2 text-lg font-extrabold text-slate-600 sm:mb-3 sm:text-xl">Qual embalagem está em mãos?</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
          {lots.map((item) => (
            <SourceButton
              key={item.id}
              selected={source?.lotId === item.id}
              title={`Validade ${formatBR(item.expiryDate)}`}
              subtitle={item.needsReview ? 'Confira na embalagem' : `Lote ${item.code} · ${expiresInText(item.daysUntilExpiry)}`}
              badge={firstToUse.has(item.id) ? 'Usar primeiro' : undefined}
              onClick={() => { setSource({ lotId: item.id }); setSubmitError(''); }}
            />
          ))}
          <SourceButton
            selected={isPackage}
            title={isPackage ? `Validade ${formatBR(packageExpiry)}` : 'Outra embalagem'}
            subtitle={isPackage ? 'Informada agora · toque para mudar' : 'Informar a validade impressa'}
            onClick={() => setSheet('expiry')}
          />
        </div>
      </section>

      {/* Armazenamento: cada cartão já mostra a data de descarte calculada. */}
      <div className={cn('grid grid-cols-1 gap-3 sm:gap-4', options.length === 2 && 'sm:grid-cols-2', options.length >= 3 && 'sm:grid-cols-3')}>
        {options.map((type) => (
          <StorageCard
            key={type}
            type={type}
            temp={temps[type]}
            suggested={hasTemperature(type) ? DEFAULT_TEMP[type] : null}
            selected={storage === type}
            state={previews[type]}
            waiting={!source}
            onSelect={() => { setStorage(type); setSubmitError(''); }}
          />
        ))}
      </div>

      {selectedPreview?.status === 'error' && selectedPreview.code === RULE_REQUIRED_CODE && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-rose-50 p-4 text-xl font-extrabold leading-snug text-rose-800 sm:p-5 sm:text-2xl">
          <AlertTriangle className="mt-1 h-8 w-8 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{selectedPreview.message}</span>
        </div>
      )}

      {selectedPreview?.status === 'ok' && selectedPreview.data.cappedByOriginalExpiry && (
        <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-3 text-base font-semibold text-amber-900 sm:p-4 sm:text-lg">
          <AlertTriangle className="h-9 w-9 shrink-0 rounded-md bg-amber-600 p-2 text-white" />
          <span className="min-w-0">
            Data limitada pela validade original do fabricante ({formatBR(selectedPreview.data.originalExpiryDate)}).
          </span>
        </div>
      )}

      {expiryWarning && (
        <div role="alert" className="rounded-2xl bg-amber-50 p-4 sm:p-5">
          <div className="flex items-start gap-3 text-xl font-extrabold leading-snug text-amber-900 sm:text-2xl">
            <AlertTriangle className="h-11 w-11 shrink-0 rounded-md bg-amber-600 p-2.5 text-white" aria-hidden="true" />
            <span className="min-w-0 break-words">{expiryWarningText(expiryWarning, typedExpiry)}</span>
          </div>
          {expiryPending ? (
            <button
              type="button"
              onClick={() => setExpiryConfirmed(`${productId}|${typedExpiry}`)}
              className="btn btn-primary mt-4 h-auto min-h-[64px] w-full touch-manipulation rounded-2xl px-4 text-xl font-extrabold sm:text-2xl"
            >
              <Check className="h-7 w-7 shrink-0" aria-hidden="true" /> Conferi na embalagem
            </button>
          ) : (
            <p className="mt-3 flex items-center gap-2 text-lg font-bold text-emerald-700 sm:text-xl"><CheckCircle2 className="h-6 w-6" aria-hidden="true" /> Conferido na embalagem</p>
          )}
        </div>
      )}

      {selectedPreview?.status === 'ok' && !selectedPreview.data.rule.validated && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-amber-50 p-3 text-base font-semibold text-amber-900 sm:p-4 sm:text-lg">
          <AlertTriangle className="h-9 w-9 shrink-0 rounded-md bg-amber-600 p-2 text-white" />
          <span className="min-w-0">Prazo do cadastro do produto, sem regra validada.</span>
        </div>
      )}

      {/* Dados já preenchidos: tocar só se precisar mudar. */}
      <div className={cn('grid grid-cols-1 gap-2 sm:gap-3', (isPackage ? 1 : 0) + (needsTemp ? 1 : 0) === 1 ? 'sm:grid-cols-2' : (isPackage && needsTemp) ? 'sm:grid-cols-3' : 'sm:grid-cols-1')}>
        {isPackage && <FieldButton icon={<Hash className="h-6 w-6" />} label="Lote" value={lot || 'Informar'} onClick={() => setSheet('lot')} warn={!lot.trim()} />}
        {hasTemperature(storage) && (
          <TempButton
            suggested={DEFAULT_TEMP[storage]}
            confirmed={confirmedTemp}
            range={selectedPreview?.status === 'ok' ? formatTemperatureRange(selectedPreview.data.rule.minTemperature, selectedPreview.data.rule.maxTemperature) : null}
            onClick={() => setSheet('temp')}
          />
        )}
        <FieldButton icon={<User className="h-6 w-6" />} label="Responsável" value={operator || 'Informar'} onClick={openOperatorSheet} warn={!operator} />
      </div>

      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2 sm:px-5 sm:py-3">
        <span className="text-lg font-bold leading-tight text-slate-600 sm:text-xl">Quantidade de etiquetas</span>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button" aria-label="Diminuir" disabled={copies <= 1} onClick={() => setCopies((n) => Math.max(1, n - 1))}
            className="flex h-14 w-14 touch-manipulation items-center justify-center rounded-2xl bg-slate-100 active:scale-95 disabled:opacity-40 sm:h-16 sm:w-16"
          >
            <Minus className="h-7 w-7" />
          </button>
          <span className="w-10 text-center text-3xl sm:w-12 sm:text-4xl font-extrabold tabular-nums">{copies}</span>
          <button
            type="button" aria-label="Aumentar" disabled={copies >= MAX_COPIES} onClick={() => setCopies((n) => Math.min(MAX_COPIES, n + 1))}
            className="flex h-14 w-14 touch-manipulation items-center justify-center rounded-2xl bg-slate-100 active:scale-95 disabled:opacity-40 sm:h-16 sm:w-16"
          >
            <Plus className="h-7 w-7" />
          </button>
        </div>
      </div>

      {submitError && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-rose-50 p-3 text-base font-bold text-rose-800 sm:p-4 sm:text-lg">
          <AlertTriangle className="h-9 w-9 shrink-0 rounded-md bg-rose-600 p-2 text-white" />
          <span className="min-w-0 break-words">{submitError}</span>
        </div>
      )}

      {/* Rodapé fixo na tela; o espaço abaixo tem a altura real dele, para nada ficar escondido atrás. */}
      <div aria-hidden="true" style={{ height: footerHeight }} />
      <div ref={footerRef} className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-100 bg-white px-3 pb-3 pt-3 sm:px-5 sm:pb-5 sm:pt-4">
        <div className="mx-auto w-full max-w-5xl">
        {bannerText && <div className="mb-2"><PreviewErrorBanner message={bannerText} /></div>}
        <LabelTemplateStatus large className="mb-2 [@media(max-height:500px)]:mb-1" />
        <button
          type="button"
          disabled={!canPrint}
          onClick={() => void handlePrint()}
          className="btn btn-accent flex h-auto min-h-[84px] w-full flex-col gap-0 rounded-3xl px-3 py-2 text-xl font-extrabold shadow-lg sm:h-28 sm:text-3xl [@media(max-height:500px)]:h-auto [@media(max-height:500px)]:min-h-[64px] [@media(max-height:500px)]:text-xl"
        >
          {submitting ? (
            <Spinner size="md" className="text-white" />
          ) : (
            <>
              <span className="flex items-center gap-2 sm:gap-3">
                {tempPending
                  ? <><Thermometer className="h-6 w-6 shrink-0 sm:h-8 sm:w-8" /> CONFIRMAR TEMPERATURA</>
                  : <><Printer className="h-6 w-6 shrink-0 sm:h-8 sm:w-8" /> IMPRIMIR ETIQUETA{copies > 1 ? ` (${copies})` : ''}</>}
              </span>
              <span className="mt-1 text-sm font-semibold opacity-90 sm:text-lg">
                {blockReason
                  ? blockReason
                  : !lotReady
                  ? 'Informe o lote (ou Sem lote legível)'
                  : tempPending && hasTemperature(storage)
                  ? `Antes de imprimir · sugerida ${formatTemperatureShort(DEFAULT_TEMP[storage])}`
                  : `${STORAGE_LABEL[storage]}${discardText ? ` · descarte ${discardText}` : ''}`}
              </span>
            </>
          )}
        </button>
        </div>
      </div>

      {confirmSheet}

      {sheet === 'lot' && (
        <KeyboardSheet
          title="Número do lote"
          hint="Use o lote impresso na embalagem. Se não houver lote legível, toque em Sem lote legível."
          placeholder="Ex.: L20261023"
          initialValue={lot}
          capitalize="upper"
          maxLength={60}
          confirmLabel="Salvar lote"
          onCancel={() => setSheet(null)}
          extraAction={{ label: 'Sem lote legível', onPress: () => { setLot(UNREADABLE_LOT); setSheet(null); } }}
          onConfirm={(value) => {
            const clean = value.trim();
            if (!clean) return 'Informe o lote.';
            setLot(clean);
            setSheet(null);
          }}
        />
      )}

      {sheet === 'expiry' && (
        <KeyboardSheet
          title="Validade da embalagem"
          hint="Digite dia, mês e ano impressos na embalagem. Ex.: 25122026"
          placeholder="DD/MM/AAAA"
          initialValue={packageExpiry ? dateDraft(packageExpiry) : ''}
          layout="date"
          maxLength={8}
          displayValue={formatDateDraft}
          confirmLabel="Usar esta validade"
          onCancel={() => { tempEdited.current = false; setSheet(null); }}
          onConfirm={(value) => {
            const expiry = parseDateDraft(value);
            if (!expiry) return 'Digite uma data real: dia, mês e ano.';
            setPackageExpiry(expiry);
            setSource({ originalExpiryDate: expiry });
            setSubmitError('');
            // Sem lote cadastrado, o código também vem da embalagem: pede logo em seguida.
            setSheet(lot.trim() ? null : 'lot');
          }}
        />
      )}

      {sheet === 'temp' && hasTemperature(storage) && (
        <KeyboardSheet
          title={`Temperatura — ${STORAGE_LABEL[storage]}`}
          hint={`Sugestão: ${formatTemperatureShort(DEFAULT_TEMP[storage])}. Confira o termômetro e confirme o valor medido. Use ± para negativo.`}
          placeholder="Ex.: 4"
          initialValue={temperatureDraft(confirmedTemp ?? DEFAULT_TEMP[storage])}
          layout="numeric"
          maxLength={6}
          confirmLabel="Confirmar temperatura"
          onLiveChange={() => { tempEdited.current = true; }}
          onCancel={() => { tempEdited.current = false; setSheet(null); }}
          onConfirm={(value) => {
            const temperature = parseTemperature(value);
            if (temperature === null) return 'Digite uma temperatura válida, em °C (de −50 a 30).';
            const source = resolveTemperatureSource({ value: temperature, suggested: DEFAULT_TEMP[storage], edited: tempEdited.current, previous: tempSources[storage] });
            setTemps((current) => ({ ...current, [storage]: temperature }));
            setTempSources((current) => ({ ...current, [storage]: source }));
            tempEdited.current = false;
            setSubmitError('');
            setSheet(null);
          }}
        />
      )}
    </div>
  );
}

// ── Peças ─────────────────────────────────────────────────
function usableLots(product: Product): ProductLot[] {
  return (product.lots ?? []).filter((item) => item.computedStatus !== 'expired');
}

export function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-3 p-4 text-center sm:gap-5 sm:p-6">
      {children}
    </div>
  );
}

function SourceButton({ selected, title, subtitle, badge, onClick }: {
  selected: boolean; title: string; subtitle: string; badge?: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'flex min-h-[72px] min-w-0 touch-manipulation items-center gap-3 rounded-2xl border px-3 py-2 text-left active:scale-[0.98] sm:min-h-[88px] sm:gap-4 sm:px-5 sm:py-3',
        selected ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white',
      )}
    >
      <CalendarDays className={cn('h-7 w-7 shrink-0 sm:h-8 sm:w-8', selected ? 'text-brand-600' : 'text-slate-500')} />
      <span className="min-w-0 flex-1">
        {badge && (
          <span className="mb-1 inline-block rounded-md bg-amber-50 px-2 py-0.5 text-sm font-bold uppercase tracking-wide text-amber-800 sm:text-base">
            {badge}
          </span>
        )}
        <span className="block break-words text-xl font-extrabold leading-tight sm:text-2xl">{title}</span>
        <span className="block break-words text-base font-semibold leading-tight text-slate-600 sm:text-lg">{subtitle}</span>
      </span>
      {selected && <Check className="h-7 w-7 shrink-0 text-brand-600" aria-hidden="true" />}
    </button>
  );
}

function StorageCard({ type, temp, suggested, selected, state, waiting, onSelect }: {
  type: StorageType; temp: number | undefined; suggested: number | null; selected: boolean; state?: PreviewState; waiting: boolean; onSelect: () => void;
}) {
  const ok = state?.status === 'ok' ? state.data : null;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'relative flex min-h-[150px] min-w-0 touch-manipulation flex-col justify-between rounded-3xl border p-4 text-left shadow-card transition-transform active:scale-[0.98] sm:min-h-[210px] sm:p-6',
        selected ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white',
      )}
    >
      {selected && (
        <span className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-brand-500 text-white">
          <Check className="h-6 w-6" />
        </span>
      )}
      <div className="flex items-center gap-3">
        <StorageIcon type={type} className="h-8 w-8 sm:h-10 sm:w-10" />
        <div>
          <div className="text-2xl font-extrabold sm:text-3xl">{STORAGE_LABEL[type]}</div>
          {suggested === null ? (
            <div className="text-lg font-semibold text-slate-600">Sem temperatura</div>
          ) : temp !== undefined ? (
            <div className="text-lg font-semibold text-slate-600">{formatTemperature(temp)}</div>
          ) : (
            <div className="text-lg font-bold text-amber-700">{formatTemperatureShort(suggested)} sugerida</div>
          )}
        </div>
      </div>

      <div className="mt-3 sm:mt-4">
        {waiting ? (
          <p className="text-lg font-bold leading-snug text-slate-600">Escolha a embalagem para calcular o descarte.</p>
        ) : state?.status === 'error' ? (
          <p className="text-lg font-bold leading-snug text-rose-700">{state.code === RULE_REQUIRED_CODE ? 'Sem prazo validado. Chame o gerente.' : previewCardText(state)}</p>
        ) : ok ? (
          <>
            <div className="text-sm font-bold uppercase tracking-wider text-slate-600">Descartar em</div>
            <div className="text-4xl font-extrabold leading-none text-charcoal-800 sm:text-5xl">{formatBR(ok.discardAt)}</div>
            <div className="mt-2 text-lg font-semibold text-slate-600">
              {weekdayShort(ok.discardAt)} · {diasText(ok.rule.shelfLifeDays)}
              {ok.cappedByOriginalExpiry ? ' · limitado pelo fabricante' : ''}
              {ok.rule.validated ? ' · regra validada' : ' · sem regra validada'}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 text-xl font-semibold text-slate-600">
            <Spinner size="sm" /> Calculando…
          </div>
        )}
      </div>
    </button>
  );
}

/** Faixa vermelha logo acima do botão fixo do rodapé: o erro da prévia (ex.: temperatura fora da regra) não pode passar despercebido. */
export function PreviewErrorBanner({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl bg-rose-600 p-4 text-lg font-extrabold leading-snug text-white sm:p-5 sm:text-2xl">
      <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0 sm:h-9 sm:w-9" aria-hidden="true" />
      <span className="min-w-0 break-words">{message}</span>
    </div>
  );
}

export function TempButton({ suggested, confirmed, range, onClick }: {
  suggested: number; confirmed: number | undefined; range: string | null; onClick: () => void;
}) {
  const isConfirmed = confirmed !== undefined;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-[72px] min-w-0 touch-manipulation items-center gap-3 rounded-2xl border bg-white px-4 py-2 text-left active:scale-[0.98] sm:min-h-[84px] sm:gap-4 sm:px-5 sm:py-3',
        isConfirmed ? 'border-slate-200' : 'border-dashed border-amber-500',
      )}
    >
      <span className={cn('shrink-0', isConfirmed ? 'text-emerald-600' : 'text-amber-600')}>
        {isConfirmed ? <Check className="h-6 w-6" /> : <Thermometer className="h-6 w-6" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold uppercase tracking-wider text-slate-600">Temperatura</span>
        {isConfirmed ? (
          <span className="block truncate text-xl font-extrabold sm:text-2xl">{formatTemperature(confirmed)}</span>
        ) : (
          <>
            <span className="block text-xl font-extrabold leading-tight text-amber-800 sm:text-2xl">{formatTemperatureShort(suggested)} sugerida</span>
            <span className="block text-sm font-bold leading-tight text-amber-700 sm:text-base">Toque para confirmar</span>
          </>
        )}
        {range && <span className="block text-sm font-semibold leading-tight text-slate-600">Faixa da regra: {range}</span>}
      </span>
    </button>
  );
}

export function FieldButton({ icon, label, value, onClick, warn }: {
  icon: React.ReactNode; label: string; value: string; onClick: () => void; warn?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-[72px] min-w-0 touch-manipulation items-center gap-3 rounded-2xl border bg-white px-4 py-2 text-left active:scale-[0.98] sm:min-h-[84px] sm:gap-4 sm:px-5 sm:py-3',
        warn ? 'border-dashed border-brand-500' : 'border-slate-200',
      )}
    >
      <span className={cn('shrink-0', warn ? 'text-brand-600' : 'text-slate-500')}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold uppercase tracking-wider text-slate-600">{label}</span>
        <span className="block truncate text-xl font-extrabold sm:text-2xl">{value}</span>
      </span>
    </button>
  );
}

