import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { isAxiosError } from 'axios';
import { ArrowLeft, Save, AlertCircle, Refrigerator, Snowflake, FileText, Package } from 'lucide-react';
import { productApi } from '@/services';
import { useToastContext } from '@/components/ui/Toast';
import { Spinner, PageLoader } from '@/components/ui/Spinner';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { LoadError } from '@/components/ui/LoadError';
import { extractError } from '@/services/api';
import {
  CATEGORY_MAX_LENGTH, OTHER_CATEGORY, buildCategoryOptions, findSimilarCategory, isSameCategory,
} from '@/utils/categories';

export function ProductFormPage() {
  const { id }   = useParams<{ id: string }>();
  const isEdit   = !!id;
  const navigate = useNavigate();
  const { toast } = useToastContext();

  const [loading,    setLoading]    = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [loadError,  setLoadError]  = useState('');
  const [loadTry,    setLoadTry]    = useState(0);

  const [categories,  setCategories]  = useState<string[]>([]);
  const [otherText,   setOtherText]   = useState('');
  const [otherError,  setOtherError]  = useState('');
  const [newCategory, setNewCategory] = useState<string | null>(null); // aguardando confirmação
  const otherRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    name:                  '',
    brand:                 '',
    category:              '',
    daysValidRefrigerated: '',
    daysValidFrozen:       '',
    daysValidAmbient:      '',
    unit:                  '',
    notes:                 '',
  });

  // Lista padrão + categorias em uso (se falhar, ainda dá para usar "Outra…")
  useEffect(() => {
    productApi.getCategories({ withDefaults: true })
      .then((r) => setCategories(r.data.data))
      .catch(() => undefined);
  }, []);

  // Load for edit: 404 volta à lista; outras falhas mostram "Tentar de novo" (nunca um formulário em branco).
  useEffect(() => {
    if (!isEdit) return;
    let active = true;
    setLoading(true);
    setLoadError('');
    productApi.getById(id).then((r) => {
      if (!active) return;
      const p = r.data.data;
      setForm({
        name:                  p.name,
        brand:                 p.brand,
        category:              p.category ?? '',
        daysValidRefrigerated: String(p.daysValidRefrigerated),
        daysValidFrozen:       String(p.daysValidFrozen),
        daysValidAmbient:      String(p.daysValidAmbient ?? 0),
        unit:                  p.unit ?? '',
        notes:                 p.notes ?? '',
      });
      setLoading(false);
    }).catch((error) => {
      if (!active) return;
      if (isAxiosError(error) && error.response?.status === 404) {
        toast('Produto não encontrado.', 'warning');
        navigate('/products', { replace: true });
        return;
      }
      setLoadError(extractError(error));
      setLoading(false);
    });
    return () => { active = false; };
  }, [id, isEdit, loadTry, navigate, toast]);

  function set(field: string, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  // Na edição, a categoria atual do produto sempre aparece, mesmo fora da lista.
  const options = useMemo(
    () => buildCategoryOptions(categories, form.category),
    [categories, form.category],
  );

  const isOther = form.category === OTHER_CATEGORY;
  const similar = isOther ? findSimilarCategory(otherText, options) : null;
  const errorId   = 'categoria-outra-erro';
  const similarId = 'categoria-outra-sugestao';
  const describedBy = [otherError && errorId, similar && similarId].filter(Boolean).join(' ') || undefined;

  function onCategoryChange(value: string) {
    set('category', value);
    setOtherError('');
    if (value !== OTHER_CATEGORY) setOtherText('');
  }

  function useSimilar(option: string) {
    set('category', option);
    setOtherText('');
    setOtherError('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const ref  = Number(form.daysValidRefrigerated) || 0;
    const cong = Number(form.daysValidFrozen) || 0;
    const amb  = Number(form.daysValidAmbient) || 0;
    if (!ref && !cong && !amb) {
      toast('Informe ao menos um tipo de validade pós-abertura (Refrigerado, Congelado ou Ambiente).', 'error');
      return;
    }

    let category = form.category;
    if (isOther) {
      const typed = otherText.trim();
      if (!typed) {
        setOtherError('Digite o nome da categoria ou escolha outra opção.');
        otherRef.current?.focus();
        return;
      }
      const equivalent = options.find((c) => isSameCategory(c, typed));
      if (equivalent) {
        category = equivalent;
      } else {
        setNewCategory(typed);
        return;
      }
    }
    await save(category, ref, cong, amb);
  }

  async function save(category: string, ref: number, cong: number, amb: number) {
    const payload = {
      name:                  form.name,
      brand:                 form.brand,
      category:              category || null,
      daysValidRefrigerated: ref,
      daysValidFrozen:       cong,
      daysValidAmbient:      amb,
      unit:                  form.unit || undefined,
      notes:                 form.notes || undefined,
    };

    setSubmitting(true);
    try {
      if (isEdit) {
        await productApi.update(id, payload);
        toast('Produto atualizado com sucesso!', 'success');
      } else {
        const { data } = await productApi.create(payload);
        toast('Produto cadastrado. Agora informe o lote recebido.', 'success');
        navigate(`/products/${data.data.id}/lots`);
        return;
      }
      navigate('/products');
    } catch (err) {
      toast(extractError(err), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <PageLoader />;
  if (loadError) {
    return (
      <div className="max-w-3xl">
        <LoadError title="Não foi possível carregar o produto." message={loadError} onRetry={() => setLoadTry((value) => value + 1)} />
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      {/* Header */}
      <div>
        <button
          onClick={() => navigate('/products')}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-charcoal-800 mb-3 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar para Produtos</span>
        </button>
        <h1 className="page-title">{isEdit ? 'Editar produto' : 'Novo produto'}</h1>
        <p className="page-subtitle">Preencha as informações do produto e suas regras de descarte após abertura.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">

        {/* Basic Info */}
        <div className="card space-y-5 p-5 sm:p-7">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="w-7 h-7 rounded-lg bg-orange-50 text-brand-600 flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold text-charcoal-800 uppercase tracking-wider">
              Identificação do produto
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nome do produto" required>
              <input
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                className="input"
                placeholder="Ex: Leite Integral Pasteurizado"
                required
              />
            </Field>

            <Field label="Marca / Fornecedor" required>
              <input
                value={form.brand}
                onChange={(e) => set('brand', e.target.value)}
                className="input"
                placeholder="Ex: Fazenda Bela Vista"
                required
              />
            </Field>

            <Field label="Categoria" htmlFor="categoria">
              <select
                id="categoria"
                value={form.category}
                onChange={(e) => onCategoryChange(e.target.value)}
                className="input"
              >
                <option value="">Sem categoria</option>
                {options.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value={OTHER_CATEGORY}>Outra…</option>
              </select>
              {isOther && (
                <div className="mt-2">
                  <label htmlFor="categoria-outra" className="sr-only">Nome da nova categoria</label>
                  <input
                    id="categoria-outra"
                    ref={otherRef}
                    autoFocus
                    aria-required="true"
                    maxLength={CATEGORY_MAX_LENGTH}
                    value={otherText}
                    onChange={(e) => { setOtherText(e.target.value); setOtherError(''); }}
                    className="input"
                    placeholder="Nome da nova categoria"
                    aria-invalid={otherError ? true : undefined}
                    aria-describedby={describedBy}
                  />
                  {otherError && (
                    <p id={errorId} role="alert" className="text-xs font-semibold text-rose-600 mt-1">{otherError}</p>
                  )}
                  {similar && (
                    <p id={similarId} className="text-xs text-slate-600 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>Parecida com: <strong>{similar}</strong>. Usar essa?</span>
                      <button
                        type="button"
                        onClick={() => useSimilar(similar)}
                        className="btn btn-outline text-xs px-3 py-2 min-h-[44px]"
                      >
                        Usar {similar}
                      </button>
                    </p>
                  )}
                </div>
              )}
            </Field>

            <Field label="Unidade de medida">
              <input
                value={form.unit}
                onChange={(e) => set('unit', e.target.value)}
                className="input"
                placeholder="Ex: Litros (L), kg, pct"
              />
            </Field>
          </div>
        </div>

        {/* Storage Rule */}
        <div className="card space-y-5 p-5 sm:p-7">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="w-7 h-7 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
              <Refrigerator className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold text-charcoal-800 uppercase tracking-wider">
              Prazo após a abertura
            </h2>
          </div>

          <div className="notice p-3.5 text-xs flex items-start gap-2.5">
            <AlertCircle className="notice-ico" />
            <span>
              Preencha ao menos uma condição (Refrigerado, Congelado ou Ambiente). Esses prazos alimentam o cálculo automático da data de descarte no momento da rotulagem.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Refrigerado (dias pós-abertura)">
              <div className="relative">
                <Refrigerator className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-sky-600" />
                <input
                  type="number"
                  min="0"
                  max="365"
                  value={form.daysValidRefrigerated}
                  onChange={(e) => set('daysValidRefrigerated', e.target.value)}
                  className="input pl-10"
                  placeholder="Ex: 3"
                />
              </div>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                Prazo máximo sob refrigeração (4 °C).
              </p>
            </Field>

            <Field label="Congelado (dias pós-abertura)">
              <div className="relative">
                <Snowflake className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-indigo-600" />
                <input
                  type="number"
                  min="0"
                  max="1095"
                  value={form.daysValidFrozen}
                  onChange={(e) => set('daysValidFrozen', e.target.value)}
                  className="input pl-10"
                  placeholder="Ex: 30"
                />
              </div>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                Prazo máximo em freezer (-18 °C).
              </p>
            </Field>

            <Field label="Dias em temperatura ambiente (após aberto)">
              <div className="relative">
                <Package className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-600" />
                <input
                  type="number"
                  min="0"
                  max="1095"
                  value={form.daysValidAmbient}
                  onChange={(e) => set('daysValidAmbient', e.target.value)}
                  className="input pl-10"
                />
              </div>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                Para produto guardado fora de refrigeração depois de aberto (secos, óleos). Deixe vazio se não se aplica.
              </p>
            </Field>
          </div>
        </div>

        {/* Notes */}
        <div className="card space-y-4 p-5 sm:p-7">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold text-charcoal-800 uppercase tracking-wider">
              Instruções e observações técnicas
            </h2>
          </div>
          <textarea
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            rows={3}
            className="input resize-none"
            placeholder="Instruções de manuseio, alérgenos ou cuidados de temperatura na bancada..."
          />
        </div>

        {/* Actions */}
        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary px-6 py-3"
          >
            {submitting ? <Spinner size="sm" className="text-white" /> : <Save className="w-4 h-4 text-brand-400" />}
            <span>{isEdit ? 'Salvar alterações' : 'Cadastrar produto'}</span>
          </button>
          <button
            type="button"
            className="btn btn-outline px-5 py-3"
            onClick={() => navigate('/products')}
          >
            Cancelar
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={newCategory !== null}
        title="Nova categoria"
        body={`Criar a categoria '${newCategory ?? ''}'?`}
        confirmLabel="Criar categoria"
        onConfirm={() => {
          const typed = newCategory ?? '';
          setNewCategory(null);
          void save(typed, Number(form.daysValidRefrigerated) || 0, Number(form.daysValidFrozen) || 0, Number(form.daysValidAmbient) || 0);
        }}
        onCancel={() => setNewCategory(null)}
      />
    </div>
  );
}

// ── Field wrapper ─────────────────────────────────────────
function Field({ label, required, htmlFor, children }: {
  label: string; required?: boolean; htmlFor?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      {children}
    </div>
  );
}
