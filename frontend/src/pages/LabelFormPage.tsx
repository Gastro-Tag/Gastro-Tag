import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { useNavigate, useSearchParams } from 'react-router';
import {
  AlertTriangle, ArrowLeft, Printer, Tag, Upload, X,
  Refrigerator, Snowflake, Package, CheckCircle2, User, Hash, Calendar, Thermometer
} from 'lucide-react';
import { productApi, labelApi } from '@/services';
import type { ExpirySource, LabelPreview, Product, ProductLot, StorageType } from '@/types';
import { useToastContext } from '@/components/ui/Toast';
import { PageLoader, Spinner } from '@/components/ui/Spinner';
import { LoadError } from '@/components/ui/LoadError';
import { FefoNotice } from '@/components/labels/FefoNotice';
import { useActiveByProduct } from '@/hooks/useActiveByProduct';
import { newLabelWarning } from '@/utils/fefo';
import { formatBR } from '@/utils/date';
import { extractError, extractErrorCode } from '@/services/api';
import { RULE_REQUIRED_CODE } from '@/utils/semRegra';
import { expiryWarningText, needsExpiryConfirmation } from '@/utils/expiryWarning';
import { cn } from '@/utils/cn';
import { printLabel } from '@/utils/printLabel';
import { createRequestKeeper } from '@/utils/requestId';
import { shiftDate, useKitchenInfo } from '@/hooks/useKitchenInfo';
import {
  TEMP_MAX, TEMP_MIN, formatTemperature, formatTemperatureShort, formatTemperatureRange, hasTemperature, parseTemperature, suggestedTemperature, temperatureDraft,
} from '@/utils/temperature';
import {
  LABEL_TEMPLATES, LABEL_TEMPLATE_SOURCE_TEXT, getLabelTemplate,
} from '@/utils/labelTemplates';
import { useLabelTemplate } from '@/hooks/useLabelTemplate';
import { LabelTemplateStatus } from '@/components/labels/LabelTemplateStatus';
import { NO_DAYS_NOTE, storageOptions } from '@/utils/totem';
import { diasText } from '@/utils/vencimento';
import { useAuthStore } from '@/store/authStore';

const PACKAGE = 'embalagem';

const STORAGE_CARD: Record<StorageType, { name: string; hint: string; icon: typeof Refrigerator; color: string }> = {
  REFRIGERADO: { name: 'Refrigerado', hint: 'Sugestão: 4 °C', icon: Refrigerator, color: 'text-sky-600' },
  CONGELADO: { name: 'Congelado', hint: 'Sugestão: −18 °C', icon: Snowflake, color: 'text-indigo-600' },
  AMBIENTE: { name: 'Ambiente', hint: 'Sem temperatura', icon: Package, color: 'text-amber-600' },
};

export function LabelFormPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToastContext();
  const productId = searchParams.get('productId') ?? '';

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [productError, setProductError] = useState('');
  const [productTry, setProductTry] = useState(0);
  const [previewTry, setPreviewTry] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  // A temperatura é SUGERIDO só se veio do botão "Usar" e não foi mexida depois.
  const [tempFromSuggestion, setTempFromSuggestion] = useState(false);
  const [requests] = useState(() => createRequestKeeper('gastrotag:requestId:label-form'));
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<(LabelPreview & { requestKey: string }) | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [expiryConfirmed, setExpiryConfirmed] = useState('');
  const [previewErrorCode, setPreviewErrorCode] = useState<string | undefined>();
  const [logoUrl, setLogoUrl] = useState<string | null>(() => localStorage.getItem('gastrotag_logo'));
  const { templateId, source: templateSource, choose: chooseTemplate, useKitchenDefault } = useLabelTemplate();
  // A data de abertura começa vazia e é preenchida uma vez com o "hoje" do servidor, não o do aparelho.
  const [dateFilled, setDateFilled] = useState(false);
  // Abertura: do limite para trás até hoje da cozinha (o servidor valida de novo).
  const kitchen = useKitchenInfo();
  const [form, setForm] = useState({
    source: '', lot: '', originalExpiryDate: '',
    responsibleName: '', openedAt: '', storageType: '' as StorageType | '', storageTemp: '',
  });
  // Aviso FEFO: só informa; se o GET falhar, nada aparece.
  const activeLabels = useActiveByProduct(productId || null, form.storageType || null);

  useEffect(() => {
    // Sem produto não há o que etiquetar: volta à lista com o aviso "Escolha o produto para etiquetar".
    if (!productId) { navigate('/products', { replace: true, state: { etiquetar: true } }); return; }
    let active = true;
    setLoading(true);
    setProductError('');
    productApi.getById(productId)
      .then(({ data }) => {
        if (!active) return;
        const nextProduct = data.data;
        setProduct(nextProduct);
        // Com mais de um lote, quem está com a embalagem na mão escolhe.
        const usable = usableLots(nextProduct);
        const single = usable.length === 1 && !usable[0].needsReview;
        const source = single ? usable[0].id : usable.length === 0 ? PACKAGE : '';
        setForm((value) => ({ ...value, source }));
        // A temperatura NÃO é preenchida: a sugestão aparece ao lado do campo e o operador a digita ou confirma.
        if (nextProduct.daysValidRefrigerated > 0) {
          setForm((value) => ({ ...value, storageType: 'REFRIGERADO' }));
        } else if (nextProduct.daysValidFrozen > 0) {
          setForm((value) => ({ ...value, storageType: 'CONGELADO' }));
        } else if ((nextProduct.daysValidAmbient ?? 0) > 0) {
          setForm((value) => ({ ...value, storageType: 'AMBIENTE' }));
        }
      })
      .catch((err) => {
        if (!active) return;
        // Só 404 é "produto não existe"; falha de rede/servidor oferece tentar de novo.
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          toast('Produto não encontrado.', 'error');
          navigate('/products', { replace: true });
        } else {
          setProductError(extractError(err));
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId, navigate, toast, productTry]);

  const isPackage = form.source === PACKAGE;
  const lots = useMemo(() => (product ? usableLots(product) : []), [product]);
  const expiredLots = useMemo(() => (product?.lots ?? []).filter((lot) => lot.computedStatus === 'expired' && !lot.needsReview), [product]);
  const selectedLot = lots.find((lot) => lot.id === form.source);
  // Os 3 armazenamentos aparecem; os sem prazo no produto ficam por último com uma nota. Uma regra ativa pode
  // dar o prazo e quem decide é o servidor (preview).
  const storageChoices = product ? storageOptions(product) : [];
  const accountName = useAuthStore((state) => state.user?.name);

  // Só o número válido segue ao servidor; sem ele, o preview calcula a data e não valida a faixa da regra.
  // Ambiente não tem temperatura: nada é exigido nem enviado, mesmo que algo tenha sido digitado antes.
  const needsTemp = hasTemperature(form.storageType);
  const temperature = needsTemp ? parseTemperature(form.storageTemp) : null;
  const tempInvalid = needsTemp && form.storageTemp.trim() !== '' && temperature === null;
  const suggested = form.storageType ? suggestedTemperature(form.storageType) : null;
  const tempMissing = needsTemp && temperature === null;

  const requestKey = useMemo(() => JSON.stringify([
    productId, form.source, form.originalExpiryDate, form.openedAt, form.storageType, temperature,
  ]), [productId, form.source, form.originalExpiryDate, form.openedAt, form.storageType, temperature]);
  const previewReady = Boolean(
    form.source && (!isPackage || form.originalExpiryDate)
    && form.storageType && (form.openedAt || !dateFilled),
  );
  const previewMatchesForm = preview?.requestKey === requestKey;
  const expiryWarning = previewMatchesForm ? preview?.expiryWarning ?? null : null;
  const expiryKey = `${productId}|${preview?.originalExpiryDate ?? ''}`;
  const expiryPending = needsExpiryConfirmation(expiryWarning, expiryKey, expiryConfirmed);
  const rangeText = previewMatchesForm && preview ? formatTemperatureRange(preview.rule.minTemperature, preview.rule.maxTemperature) : null;

  useEffect(() => {
    if (!product || !previewReady) {
      setPreview(null);
      setPreviewError('');
      setPreviewErrorCode(undefined);
      setPreviewLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      setPreviewError('');
      setPreviewErrorCode(undefined);
      try {
        const { data } = await labelApi.preview({
          ...expirySource(form.source, form.originalExpiryDate),
          productId, openedAt: form.openedAt || undefined,
          storageType: form.storageType as StorageType,
          storageTemperature: temperature ?? undefined,
        });
        if (active) {
          setPreview({ ...data.data, requestKey });
          if (!dateFilled) {
            setDateFilled(true);
            setForm((value) => ({ ...value, openedAt: data.data.openedAt.slice(0, 10) }));
          }
        }
      } catch (error) {
        if (active) { setPreview(null); setPreviewError(extractError(error)); setPreviewErrorCode(extractErrorCode(error)); }
      } finally {
        if (active) setPreviewLoading(false);
      }
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [product, productId, form.source, form.originalExpiryDate, form.openedAt, form.storageType, temperature, previewReady, requestKey, dateFilled, previewTry]);

  function setField(field: 'source' | 'lot' | 'originalExpiryDate' | 'responsibleName' | 'openedAt' | 'storageType' | 'storageTemp', value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!form.storageType || !previewMatchesForm || tempMissing || expiryPending) return;
    setSubmitting(true);
    let createdLabel: import('@/types').Label | null = null;
    try {
      const payload = {
        ...expirySource(form.source, form.originalExpiryDate),
        productId,
        lot: isPackage ? form.lot.trim() : undefined,
        responsibleName: form.responsibleName.trim(),
        openedAt: form.openedAt,
        storageType: form.storageType,
        ...(temperature !== null ? { storageTemperature: temperature } : {}),
      };
      const temperatureSource = temperature === null ? undefined : tempFromSuggestion && temperature === suggested ? 'SUGERIDO' : 'DIGITADO';
      const { data } = await labelApi.create({ ...payload, ...(temperatureSource ? { temperatureSource } : {}), requestId: requests.idFor(payload) });
      createdLabel = data.data;
      requests.reset();
      printLabel(createdLabel, logoUrl);
      try {
        await labelApi.registerPrint(createdLabel.id);
        toast('Etiqueta gerada e impressão enviada!', 'success');
      } catch {
        toast('Etiqueta gerada. Falha ao atualizar contador de impressão.', 'warning');
      }
      navigate('/labels');
    } catch (error) {
      toast(createdLabel
        ? 'Etiqueta criada, mas ocorreu um erro na impressão. Ela está salva no histórico.'
        : extractError(error), 'error');
      if (createdLabel) navigate('/labels');
    } finally {
      setSubmitting(false);
    }
  }

  function handleLogoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast('Envie um arquivo PNG, JPG ou WebP.', 'error'); return;
    }
    if (file.size > 2 * 1024 * 1024) { toast('Tamanho máximo permitido: 2 MB.', 'error'); return; }
    const reader = new FileReader();
    reader.onloadend = () => {
      const value = reader.result as string;
      setLogoUrl(value);
      localStorage.setItem('gastrotag_logo', value);
      toast('Logo institucional salvo.', 'success');
    };
    reader.readAsDataURL(file);
  }

  function removeLogo() {
    setLogoUrl(null);
    localStorage.removeItem('gastrotag_logo');
  }

  if (loading) return <PageLoader />;
  if (productError) {
    return <LoadError title="Não foi possível carregar o produto." message={productError} onRetry={() => setProductTry((n) => n + 1)} />;
  }
  if (!product) return null;

  return (
    <div className="max-w-6xl space-y-6">
      {/* Header */}
      <div>
        <button
          onClick={() => navigate('/products')}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-charcoal-800 mb-3 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar para Produtos</span>
        </button>
        <h1 className="page-title">Gerar etiqueta</h1>
        <p className="page-subtitle">
          Produto: <strong className="text-charcoal-800">{product.name}</strong> • Marca: {product.brand}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">

        {/* Left: Input Form */}
        <div className="lg:col-span-7 space-y-6">
          <form id="label-form" onSubmit={handleSubmit} className="card p-6 sm:p-7 space-y-5">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-7 h-7 rounded-lg bg-orange-50 text-brand-600 flex items-center justify-center">
                <Tag className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-bold text-charcoal-800 uppercase tracking-wider">
                Dados da manipulação
              </h2>
            </div>

            {expiredLots.length > 0 && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 text-xs font-medium text-rose-800">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {expiredLots.map((lot) => `Lote ${lot.code} vencido em ${formatBR(lot.expiryDate)}`).join('; ')}. Não use: descarte.
                </span>
              </div>
            )}

            {activeLabels && form.storageType && <FefoNotice text={newLabelWarning(activeLabels.items, form.storageType, activeLabels.total)} />}

            <Field label="Embalagem em mãos" htmlFor="label-source" required>
              <select
                id="label-source"
                value={form.source}
                onChange={(e) => setField('source', e.target.value)}
                className="input"
                required
              >
                {lots.length > 0 && !(lots.length === 1 && !lots[0].needsReview) && (
                  <option value="">Selecione o lote da embalagem</option>
                )}
                {lots.map((lot) => (
                  <option key={lot.id} value={lot.id}>
                    Lote {lot.code} — validade {formatBR(lot.expiryDate)}{lot.needsReview ? ' (confira na embalagem)' : ''}
                  </option>
                ))}
                <option value={PACKAGE}>Outra embalagem: informar validade</option>
              </select>
            </Field>

            {isPackage && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Número do lote" htmlFor="label-lot" required>
                  <div className="relative">
                    <Hash className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      id="label-lot"
                      value={form.lot}
                      onChange={(e) => setField('lot', e.target.value)}
                      className="input pl-10"
                      placeholder="Ex: LOTE-2026-10"
                      required
                      maxLength={60}
                    />
                  </div>
                </Field>

                <Field label="Validade impressa na embalagem" htmlFor="label-expiry" required>
                  <div className="relative">
                    <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      id="label-expiry"
                      type="date"
                      value={form.originalExpiryDate}
                      onChange={(e) => setField('originalExpiryDate', e.target.value)}
                      className="input pl-10"
                      required
                    />
                  </div>
                </Field>
              </div>
            )}

            <Field label="Responsável pela manipulação" htmlFor="label-responsible" required>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="label-responsible"
                  value={form.responsibleName}
                  onChange={(e) => setField('responsibleName', e.target.value)}
                  className="input pl-10"
                  placeholder="Nome completo de quem está manipulando"
                  required
                  maxLength={100}
                />
              </div>
              {accountName && form.responsibleName.trim() !== accountName && (
                <button
                  type="button"
                  className="mt-1.5 min-h-[32px] text-xs font-bold text-brand-700 underline underline-offset-2"
                  onClick={() => setField('responsibleName', accountName)}
                >
                  Usar meu nome ({accountName})
                </button>
              )}
            </Field>

            <Field label="Data de abertura / preparo" htmlFor="label-opened" required>
              <div className="relative max-w-sm">
                <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="label-opened"
                  type="date"
                  value={form.openedAt}
                  min={kitchen ? shiftDate(kitchen.kitchenToday, -kitchen.maxBackdateDays) : undefined}
                  max={kitchen?.kitchenToday}
                  onChange={(e) => setField('openedAt', e.target.value)}
                  className="input pl-10"
                  required
                />
              </div>
              {kitchen && (
                <p className="mt-1.5 text-xs font-medium text-slate-600">
                  {kitchen.maxBackdateDays === 0
                    ? 'Só é possível usar a data de hoje.'
                    : `Hoje ou até ${kitchen.maxBackdateDays} ${kitchen.maxBackdateDays === 1 ? 'dia' : 'dias'} para trás.`}
                </p>
              )}
            </Field>

            <Field label="Condição de armazenamento" required>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-1.5">
                {storageChoices.map(({ type, hasDays }) => {
                  const info = STORAGE_CARD[type];
                  const Icon = info.icon;
                  return (
                    <label
                      key={type}
                      className={cn(
                        'flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all',
                        form.storageType === type
                          ? 'border-brand-500 bg-brand-50 text-charcoal-800'
                          : 'border-slate-300 hover:border-slate-400 bg-white text-slate-600'
                      )}
                    >
                      <input
                        type="radio"
                        name="storageType"
                        value={type}
                        checked={form.storageType === type}
                        onChange={() => setField('storageType', type)}
                        className="accent-brand-600"
                      />
                      <Icon className={cn('w-5 h-5 shrink-0', info.color)} />
                      <div>
                        <span className="text-xs font-bold block">{info.name}</span>
                        <span className="text-[11px] text-slate-600">{info.hint}</span>
                        {!hasDays && <span className="mt-0.5 block text-[11px] font-semibold text-amber-700">{NO_DAYS_NOTE}</span>}
                      </div>
                    </label>
                  );
                })}
              </div>
            </Field>

            {form.storageType === 'AMBIENTE' ? (
              <p className="notice px-3.5 py-2.5 text-xs font-semibold">
                Temperatura ambiente: a etiqueta sai sem temperatura.
              </p>
            ) : (
            <Field label="Temperatura medida no ponto (°C)" required htmlFor="storage-temperature">
              <div className="relative max-w-sm">
                <Thermometer className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="storage-temperature"
                  value={form.storageTemp}
                  onChange={(e) => { setTempFromSuggestion(false); setField('storageTemp', e.target.value); }}
                  className={cn('input pl-10', tempInvalid && 'border-rose-400')}
                  placeholder="Digite a temperatura, ex.: 4 ou -18"
                  inputMode="decimal"
                  autoComplete="off"
                  required
                  maxLength={10}
                  aria-invalid={tempInvalid}
                  aria-describedby="storage-temperature-help"
                />
              </div>
              <div id="storage-temperature-help" className="mt-1.5 space-y-1.5 text-[11px]">
                {tempInvalid && (
                  <p role="alert" className="font-semibold text-rose-600">
                    Digite um número entre {formatTemperatureShort(TEMP_MIN)} e {formatTemperatureShort(TEMP_MAX)} (aceita vírgula).
                  </p>
                )}
                {suggested !== null && temperature !== suggested && (
                  <p className="flex flex-wrap items-center gap-2 text-slate-500">
                    <span>Sugestão: {formatTemperatureShort(suggested)} (não é medição).</span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => { setTempFromSuggestion(true); setField('storageTemp', temperatureDraft(suggested)); }}
                    >
                      Usar {formatTemperatureShort(suggested)}
                    </button>
                  </p>
                )}
                {rangeText && (
                  <p className="font-semibold text-slate-600">Faixa da regra: {rangeText}</p>
                )}
                {temperature === null && !tempInvalid && (
                  <p className="text-slate-600">Informe a temperatura conferida agora para gerar a etiqueta.</p>
                )}
              </div>
            </Field>
            )}
          </form>

          {/* Ajustes do aparelho (logo e modelo): recolhidos, não são dados do alimento */}
          <details className="card group">
            <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-600 [&::-webkit-details-marker]:hidden">
              <span>Ajustes de impressão deste aparelho</span>
              <span className="text-[11px] font-semibold normal-case tracking-normal">
                Etiqueta: {getLabelTemplate(templateId).name} · {logoUrl ? 'logo da cozinha' : 'logo GastroTag'}
              </span>
            </summary>
            <div className="space-y-4 px-5 pb-5">
          {/* Logo Customizer */}
          <div className="rounded-2xl border border-slate-200 p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600 pb-2 border-b border-slate-100 mb-3">
              Identificação do estabelecimento
            </p>
            {logoUrl ? (
              <div className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 bg-slate-50">
                <img src={logoUrl} alt="Logo Cozinha" className="max-h-10 object-contain" />
                <button
                  type="button"
                  onClick={removeLogo}
                  className="btn btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
                >
                  <X className="h-4 w-4" />
                  <span>Remover logo customizado</span>
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-between p-3.5 rounded-xl border border-dashed border-slate-200 hover:border-brand-500 hover:bg-brand-50 transition-all">
                <div className="flex items-center gap-3">
                  <Upload className="w-5 h-5 text-slate-400" />
                  <div>
                    <span className="text-xs font-bold text-slate-700 block">Personalizar logo da cozinha</span>
                    <span className="text-[11px] text-slate-600">Padrão: logo oficial do GastroTag (PNG, JPG até 2 MB)</span>
                  </div>
                </div>
                <span className="btn btn-outline btn-sm">Selecionar</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoUpload} />
              </label>
            )}
          </div>

          {/* Modelo de etiqueta (por aparelho) */}
          <div className="rounded-2xl border border-slate-200 p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600 pb-2 border-b border-slate-100 mb-3">
              Modelo da etiqueta
            </p>
            <p role="status" className="mb-2 text-xs font-semibold text-slate-600">
              Vale: {getLabelTemplate(templateId).name} ({LABEL_TEMPLATE_SOURCE_TEXT[templateSource].toLowerCase()})
            </p>
            <div role="radiogroup" aria-label="Modelo da etiqueta" className="space-y-2">
              <button
                type="button"
                role="radio"
                aria-checked={templateSource !== 'device'}
                onClick={useKitchenDefault}
                className={cn(
                  'flex w-full min-h-[3.25rem] items-center gap-3 rounded-xl border p-3 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                  templateSource !== 'device' ? 'border-brand-500 bg-brand-50' : 'border-slate-300 hover:border-slate-400'
                )}
              >
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-slate-700">Padrão da cozinha</span>
                  <span className="block text-[11px] text-slate-600">Usa o modelo definido em Regras de validade › Ajustes da cozinha e remove a exceção deste aparelho.</span>
                </span>
              </button>
              {LABEL_TEMPLATES.map((template) => {
                const selected = templateSource === 'device' && template.id === templateId;
                const ratio = template.widthMm && template.heightMm ? template.widthMm / template.heightMm : 0.75;
                return (
                  <button
                    key={template.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => chooseTemplate(template.id)}
                    className={cn(
                      'flex w-full min-h-[3.25rem] items-center gap-3 rounded-xl border p-3 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                      selected ? 'border-brand-500 bg-brand-50' : 'border-slate-300 hover:border-slate-400'
                    )}
                  >
                    <span className="flex h-12 w-16 shrink-0 items-center justify-center" aria-hidden="true">
                      <span
                        className={cn('block border bg-white', selected ? 'border-brand-500' : 'border-slate-400')}
                        style={ratio >= 1.2
                          ? { width: '100%', aspectRatio: String(ratio), maxHeight: '100%' }
                          : { height: '100%', aspectRatio: String(ratio) }}
                      />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-slate-700">{template.name}</span>
                      <span className="block text-[11px] text-slate-600">{template.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] text-slate-600">
              Escolher um modelo aqui é uma exceção que vale só para este aparelho, na impressão pelo painel e pelo totem. Em etiqueta térmica, escolha o mesmo
              tamanho de papel na impressora ({getLabelTemplate(templateId).name}).
            </p>
          </div>

            </div>
          </details>

          {expiryWarning && preview && (
            <div id="aviso-validade-digitada" role="alert" className="p-3.5 notice text-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="notice-ico" />
                <span><strong>Confira a validade digitada.</strong> {expiryWarningText(expiryWarning, preview.originalExpiryDate)}</span>
              </div>
              {expiryPending ? (
                <button type="button" className="btn btn-outline btn-sm mt-3 min-h-11 w-full sm:w-auto" onClick={() => setExpiryConfirmed(expiryKey)}>
                  Conferi na embalagem
                </button>
              ) : (
                <p className="mt-2 flex items-center gap-1.5 font-bold text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Conferido na embalagem.</p>
              )}
            </div>
          )}

          <LabelTemplateStatus />
          <button
            type="submit"
            form="label-form"
            disabled={submitting || !previewMatchesForm || previewLoading || tempMissing || expiryPending}
            aria-describedby={expiryPending ? 'aviso-validade-digitada' : undefined}
            className="btn btn-accent w-full py-3.5 text-sm font-bold shadow-md"
          >
            {submitting || previewLoading ? (
              <Spinner size="sm" className="text-white" />
            ) : (
              <>
                <Printer className="h-4 w-4" />
                <span>Gerar e imprimir etiqueta</span>
              </>
            )}
          </button>
        </div>

        {/* Right: Real-time Label Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Pré-Visualização em Tempo Real
            </p>
            {preview && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                <CheckCircle2 className="w-3 h-3" />
                <span>Data calculada</span>
              </span>
            )}
          </div>

          {previewError && (
            <div role="alert" className={previewErrorCode === RULE_REQUIRED_CODE
              ? 'notice-error p-4 text-sm font-bold'
              : 'p-4 rounded-xl bg-rose-50 text-rose-700 text-xs font-medium'}>
              <p>{previewError}</p>
              <button type="button" className="btn btn-outline btn-sm mt-3" onClick={() => setPreviewTry((n) => n + 1)}>
                Tentar de novo
              </button>
            </div>
          )}

          <div className="p-6 rounded-3xl border border-dashed border-slate-200 bg-slate-100/60 flex justify-center">
            <LabelPreviewCard
              product={product}
              lot={selectedLot?.code ?? form.lot}
              responsibleName={form.responsibleName}
              openedAt={form.openedAt}
              storageType={form.storageType}
              storageTemp={form.storageType === 'AMBIENTE' ? 'Ambiente' : temperature !== null ? formatTemperature(temperature) : ''}
              preview={previewMatchesForm ? preview : null}
              previewLoading={previewLoading}
              logoUrl={logoUrl || '/logo.png'}
            />
          </div>

          {previewMatchesForm && preview && !preview.rule.validated && (
            <div role="alert" className="flex items-start gap-2.5 p-3.5 notice text-xs">
              <AlertTriangle className="notice-ico" />
              <span>
                <strong>Prazo do cadastro do produto, sem regra validada.</strong> A etiqueta sairá com este aviso.
                Um administrador pode cadastrar a regra em Regras de validade.
              </span>
            </div>
          )}

          {previewMatchesForm && preview?.cappedByOriginalExpiry && (
            <div className="flex items-start gap-2.5 p-3.5 notice text-xs">
              <AlertTriangle className="notice-ico" />
              <span>
                <strong>Limite pela validade original:</strong> O prazo calculado foi limitado pela data de validade original do fabricante ({formatBR(preview.originalExpiryDate)}).
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function usableLots(product: Product): ProductLot[] {
  return (product.lots ?? []).filter((lot) => lot.computedStatus !== 'expired');
}

function expirySource(source: string, originalExpiryDate: string): ExpirySource {
  return source === PACKAGE ? { originalExpiryDate } : { lotId: source };
}

// ── Preview Card Component ─────────────────────────────
function LabelPreviewCard({
  product, lot, responsibleName, openedAt, storageType, storageTemp, preview, previewLoading, logoUrl
}: {
  product: Product;
  lot: string;
  responsibleName: string;
  openedAt: string;
  storageType: StorageType | '';
  storageTemp: string;
  preview: LabelPreview | null;
  previewLoading: boolean;
  logoUrl: string | null;
}) {
  return (
    <div className="w-full max-w-[340px] bg-white rounded-2xl border-2 border-charcoal-800 shadow-card-lg overflow-hidden text-slate-900 font-sans text-xs">
      {/* Header */}
      <div className="bg-charcoal-800 px-4 py-2.5 text-white flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-brand-400" />
          <span className="text-[11px] font-extrabold uppercase tracking-wider">Identificação</span>
        </div>
        <span className="font-mono text-[9px] text-slate-300 font-bold bg-slate-700/60 px-1.5 py-0.5 rounded">
          PRÉVIA
        </span>
      </div>

      <div className="p-4 space-y-3.5">
        {/* Logo */}
        <div className="flex justify-center border-b border-slate-100 pb-2.5">
          <img src={logoUrl || '/logo.png'} alt="GastroTag" className="max-h-8 object-contain" />
        </div>

        {/* Product Details */}
        <div>
          <h3 className="font-extrabold text-sm text-charcoal-800 leading-tight">{product.name}</h3>
          <p className="text-[11px] text-slate-500 font-medium">Marca: {product.brand}</p>
        </div>

        {/* Grid info */}
        <div className="grid grid-cols-2 gap-2.5 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
          <div>
            <span className="text-[9px] font-bold uppercase text-slate-600 block">Lote</span>
            <span className="text-xs font-bold text-charcoal-800 truncate block">{lot || '—'}</span>
          </div>
          <div>
            <span className="text-[9px] font-bold uppercase text-slate-600 block">Data Abertura</span>
            <span className="text-xs font-bold text-charcoal-800 block">{formatBR(openedAt)}</span>
          </div>
          <div>
            <span className="text-[9px] font-bold uppercase text-slate-600 block">Armazenamento</span>
            <span className="text-xs font-bold text-charcoal-800 block">
              {storageType === 'REFRIGERADO' ? 'Refrigerado' : storageType === 'CONGELADO' ? 'Congelado' : storageType === 'AMBIENTE' ? 'Ambiente' : '—'}
            </span>
          </div>
          {storageType !== 'AMBIENTE' && (
            <div>
              <span className="text-[9px] font-bold uppercase text-slate-600 block">Temperatura</span>
              <span className="text-xs font-bold text-charcoal-800 block">{storageTemp || '—'}</span>
            </div>
          )}
        </div>

        {/* Big Discard Banner */}
        <div className="bg-brand-600 rounded-xl p-3 text-white flex items-center justify-between shadow-xs">
          <div>
            <span className="text-[9px] font-bold uppercase tracking-wider opacity-90 block">Data de Descarte</span>
            <span className="text-sm font-extrabold tracking-tight">
              {preview ? formatBR(preview.discardAt) : previewLoading ? 'Calculando...' : 'Preencha dados'}
            </span>
          </div>
          <span className="text-[10px] font-bold bg-black/20 px-2 py-1 rounded-md">
            {preview ? diasText(preview.rule.shelfLifeDays) : '—'}
          </span>
        </div>

        {preview && (
          <div className="text-[10px] text-slate-500 font-medium">
            {preview.rule.validated
              ? `Fonte: ${preview.rule.source}${preview.rule.version != null ? ` (v${preview.rule.version})` : ''}`
              : 'Prazo sem regra validada'}
          </div>
        )}

        {/* Signature & Responsible */}
        <div className="pt-2 border-t border-slate-100">
          <div className="text-[10px] text-slate-500 mb-0.5">
            Responsável: <strong className="text-charcoal-800">{responsibleName || '—'}</strong>
          </div>
          <div className="h-5 border-b border-slate-300" />
          <div className="text-center text-[8px] text-slate-600 mt-0.5 uppercase tracking-wide">
            Assinatura do Manipulador
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Field wrapper ─────────────────────────────────────────
function Field({ label, required, htmlFor, children }: { label: string; required?: boolean; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      {children}
    </div>
  );
}
