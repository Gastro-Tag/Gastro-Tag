import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { isAxiosError } from 'axios';
import { AlertTriangle, CheckCircle2, Printer, Scissors, ShieldCheck, Trash2, User } from 'lucide-react';
import { labelApi } from '@/services';
import { extractError } from '@/services/api';
import type { DiscardReason, Label, LabelOutcome } from '@/types';
import { KeyboardSheet } from '@/components/totem/KeyboardSheet';
import { FefoNotice } from '@/components/labels/FefoNotice';
import { Spinner } from '@/components/ui/Spinner';
import { useActiveByProduct } from '@/hooks/useActiveByProduct';
import { useConfirmOperator } from '@/hooks/useConfirmOperator';
import { useKitchenInfo } from '@/hooks/useKitchenInfo';
import { useTotemStore } from '@/store/totemStore';
import { daysBetween, formatBR, formatDateTimeBR, kitchenDayOf } from '@/utils/date';
import { CODE_LENGTH, codeActions, codeProblem, dueState, earlierWarning, normalizeCode } from '@/utils/fefo';
import { isHandlerInvalid } from '@/utils/handler';
import { printLabel } from '@/utils/printLabel';
import { outcomeText, REASON_LABEL } from '@/utils/labelStatus';
import { STORAGE_LABEL, getHandlerToken, getOperator } from '@/utils/totem';
import { cn } from '@/utils/cn';
import { diasText, labelExpiredText } from '@/utils/vencimento';

const deviceToday = kitchenDayOf;

/**
 * Folha da etiqueta pelo código. Sem `code`: teclado só com o alfabeto do código. Com `code` (já digitado na busca
 * única da tela inicial): consulta direto e abre a folha, ou mostra o erro do servidor. Com `label` (toque no cartão
 * da tela "Etiquetas"): abre a folha direto, sem nova consulta.
 */
export function CodeLookupSheet({ code, label: initial, onClose, onClosedLabel }: {
  code?: string; label?: Label; onClose: () => void; onClosedLabel?: () => void;
}) {
  const [label, setLabel] = useState<Label | null>(initial ?? null);

  if (label) return <CodeLabelSheet label={label} onClose={onClose} onClosedLabel={onClosedLabel} />;
  if (code) return <CodeAutoLookup code={code} onFound={setLabel} onClose={onClose} />;
  return (
    <KeyboardSheet
      title="Buscar pelo código"
      hint="Digite o código impresso na etiqueta (8 letras e números)."
      placeholder="Código"
      layout="code"
      capitalize="upper"
      maxLength={CODE_LENGTH}
      confirmLabel="Buscar"
      cancelLabel="Fechar"
      announce={(value) => `${value.length} de ${CODE_LENGTH} caracteres`}
      onCancel={onClose}
      onConfirm={async (value) => {
        const problem = codeProblem(value);
        if (problem) return problem;
        try {
          const { data } = await labelApi.byCode(normalizeCode(value));
          setLabel(data.data);
        } catch (err) {
          return extractError(err);
        }
      }}
    />
  );
}

function CodeAutoLookup({ code, onFound, onClose }: { code: string; onFound: (label: Label) => void; onClose: () => void }) {
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    labelApi.byCode(normalizeCode(code))
      .then(({ data }) => { if (active) onFound(data.data); })
      .catch((err) => { if (active) setError(extractError(err)); });
    return () => { active = false; };
  }, [code, onFound]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3" role="dialog" aria-modal="true" aria-label={`Etiqueta ${code}`}>
      <div className="w-full max-w-md rounded-3xl bg-white p-5 text-center shadow-2xl">
        <p className="text-2xl font-extrabold">Etiqueta <span className="font-mono">{code}</span></p>
        {error ? (
          <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-lg font-bold text-rose-700">{error}</p>
        ) : (
          <div className="mt-4 flex items-center justify-center gap-3 text-lg font-bold text-slate-600"><Spinner size="md" /> Buscando…</div>
        )}
        <button type="button" onClick={onClose} className="btn btn-outline mt-5 h-14 w-full text-lg">Fechar</button>
      </div>
    </div>
  );
}

type Step = { kind: 'view' } | { kind: 'reason' } | { kind: 'confirm'; outcome: LabelOutcome; reason?: DiscardReason } | { kind: 'done'; text: string; tone: 'ok' | 'warn' };

/** Folha da etiqueta achada pelo código: dados, situação e as mesmas ações do "Para descartar", mais "Dividir". */
function CodeLabelSheet({ label, onClose, onClosedLabel }: { label: Label; onClose: () => void; onClosedLabel?: () => void }) {
  const navigate = useNavigate();
  const { operator, handlerToken, openOperatorSheet, syncOperator, invalidateOperator } = useTotemStore();
  const { guard, sheet: confirmSheet } = useConfirmOperator('O nome fica no registro do descarte.');
  const kitchen = useKitchenInfo();
  const activeLabels = useActiveByProduct(label.status !== 'ENCERRADA' ? label.productId : null, label.storageType);
  const [step, setStep] = useState<Step>({ kind: 'view' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const stepRef = useRef(step);
  stepRef.current = step;

  const active = label.status !== 'ENCERRADA';
  const today = kitchen?.kitchenToday ?? deviceToday();
  const state = dueState(label.discardAt, kitchen?.kitchenToday, deviceToday());
  const expired = state === 'expired';
  const actions = codeActions(state);
  const daysPast = daysBetween(label.discardAt, today);
  const daysLeft = daysBetween(today, label.discardAt);
  const productName = label.productName ?? label.product?.name ?? '—';
  const stepKey = step.kind === 'confirm' ? `confirm-${step.outcome}-${step.reason ?? ''}` : step.kind;

  // Foco inicial no botão principal de cada passo; Esc fecha (ou volta) e Tab fica preso na folha.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    primaryRef.current?.focus();
    return () => { previous?.focus?.(); };
  }, [stepKey]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // A pergunta "Você é X?" e a folha do responsável ficam por cima e cuidam do próprio foco e do Esc.
      if (document.querySelector('[data-confirm-operator]') || useTotemStore.getState().operatorSheetOpen) return;
      if (event.key === 'Escape') {
        if (lock.current) return;
        if (stepRef.current.kind !== 'view') setStep({ kind: 'view' }); else onClose();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement as HTMLElement | null;
      if (!current || !items.includes(current)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && current === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && current === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  function ask(outcome: LabelOutcome, reason?: DiscardReason) {
    // O responsável do turno entra no registro: sem ele, pede antes de confirmar.
    if (!getOperator()) { syncOperator(); openOperatorSheet(); return; }
    setError('');
    // Descarte sem prazo vencido: pergunta o motivo real antes (nunca grava um motivo que não aconteceu).
    if (outcome === 'DESCARTADO' && !reason) {
      if (actions.discardReasons.length > 1) { setStep({ kind: 'reason' }); return; }
      reason = actions.discardReasons[0];
    }
    setStep({ kind: 'confirm', outcome, reason });
  }

  async function confirm(outcome: LabelOutcome, reason: DiscardReason | undefined, confirmed = false) {
    if (lock.current) return;
    const responsible = getOperator();
    if (!responsible) { syncOperator(); openOperatorSheet(); setStep({ kind: 'view' }); return; }
    // Responsável salvo de antes de uma parada: pergunta "Você é X?" e, no "Sim", segue sem novo toque.
    if (!confirmed) { void guard(() => void confirm(outcome, reason, true)); return; }
    lock.current = true;
    setSubmitting(true);
    setError('');
    try {
      // Com PIN confirmado, o servidor usa o nome do operador do token; sem ele, o nome do turno.
      const token = getHandlerToken();
      const { data: result } = await labelApi.close(label.id, {
        outcome,
        discardReason: outcome === 'DESCARTADO' ? reason : undefined,
        ...(token ? { handlerToken: token } : { responsibleName: responsible }),
      });
      onClosedLabel?.();
      const children = result.meta?.activeChildren ?? [];
      setStep(children.length > 0
        ? { kind: 'done', tone: 'warn', text: `${label.shortCode} encerrada. As filhas ${children.map((child) => child.shortCode).join(', ')} continuam ativas e precisam ser encerradas.` }
        : { kind: 'done', tone: 'ok', text: `${label.shortCode} registrada como ${outcome === 'USADO' ? 'usada' : 'descartada'}.` });
    } catch (err) {
      if (isHandlerInvalid(err)) {
        invalidateOperator(); // limpa o operador e pede o PIN de novo
        setStep({ kind: 'view' });
      }
      setError(extractError(err));
    } finally {
      lock.current = false;
      setSubmitting(false);
    }
  }

  // Reimprimir (vinha do cartão de "Últimas"): imprime primeiro e depois registra no histórico.
  async function reprint() {
    if (lock.current) return;
    lock.current = true;
    setSubmitting(true);
    setError('');
    try {
      try {
        printLabel(label, localStorage.getItem('gastrotag_logo'));
      } catch {
        setError('Não foi possível abrir a impressão. Confira a impressora e tente de novo.');
        return;
      }
      try {
        await labelApi.registerPrint(label.id);
        onClosedLabel?.();
        setStep({ kind: 'done', tone: 'ok', text: `${label.shortCode} reimpressa e registrada no histórico.` });
      } catch (err) {
        if (isAxiosError(err) && !err.response) {
          // Sem resposta (rede): a impressão já saiu, o aviso não pode sugerir que nada foi impresso.
          setStep({ kind: 'done', tone: 'warn', text: 'Etiqueta enviada para impressão, mas o registro no histórico falhou (sem rede?). A contagem de impressões pode ficar desatualizada.' });
        } else {
          // Com resposta (ex.: 409 etiqueta encerrada): o servidor recusou; a etiqueta impressa não vale.
          setError(`${extractError(err)} Não use a etiqueta impressa.`);
          onClosedLabel?.();
        }
      }
    } finally {
      lock.current = false;
      setSubmitting(false);
    }
  }

  const fefoUsed = step.kind === 'confirm' && step.outcome === 'USADO' && activeLabels
    ? earlierWarning(activeLabels.items, label) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55" role="dialog" aria-modal="true" aria-label={`Etiqueta ${label.shortCode}`}>
      <div ref={panelRef} className="max-h-[100dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl bg-slate-100 p-4 pb-5 shadow-2xl sm:rounded-t-[32px] sm:p-6 sm:pb-8 [@media(max-height:500px)]:rounded-none">
        {step.kind === 'done' ? (
          <>
            <div className={cn('flex items-start gap-3 rounded-2xl p-4 text-xl font-extrabold sm:text-2xl', step.tone === 'ok' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900')} role="status">
              {step.tone === 'ok'
                ? <CheckCircle2 className="h-10 w-10 shrink-0 rounded-md bg-emerald-600 p-2 text-white" />
                : <AlertTriangle className="h-10 w-10 shrink-0 rounded-md bg-amber-600 p-2 text-white" />}
              <span className="min-w-0 break-words">{step.text}</span>
            </div>
            <button ref={primaryRef} type="button" onClick={onClose} className="btn btn-accent mt-4 h-16 w-full text-lg font-extrabold sm:h-20 sm:text-xl">Concluir</button>
          </>
        ) : (
          <>
            <h2 className="text-2xl font-extrabold text-charcoal-800 sm:text-3xl">
              {step.kind === 'confirm' ? (step.outcome === 'DESCARTADO' ? 'Confirmar descarte?' : 'Confirmar uso?') : step.kind === 'reason' ? 'Qual o motivo do descarte?' : 'Etiqueta encontrada'}
            </h2>

            <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="break-words text-xl font-extrabold sm:text-2xl">{productName}</div>
              <div className="mt-1 break-words text-base font-medium text-slate-500 sm:text-lg">
                <span className="font-mono font-bold text-charcoal-800">{label.shortCode}</span> · Lote {label.lot} · {STORAGE_LABEL[label.storageType]}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-base font-semibold text-slate-600 sm:text-lg">
                <span>Abertura <strong className="text-charcoal-800">{formatBR(label.openedAt)}</strong></span>
                <span>Descarte <strong className="text-charcoal-800">{formatBR(label.discardAt)}</strong></span>
              </div>
              {active ? (
                <div className={cn('mt-2 inline-block rounded-md px-2.5 py-1 text-base font-bold', expired ? 'bg-rose-50 text-rose-700' : daysLeft <= 2 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800')}>
                  Ativa · {expired
                    ? (daysPast > 0 ? labelExpiredText(daysPast) : 'Vencida')
                    : daysLeft === 0 ? 'Vence hoje' : `Vence em ${diasText(daysLeft)}`}
                </div>
              ) : (
                <div className="mt-2 rounded-md bg-slate-100 px-2.5 py-1 text-base font-bold text-slate-700">
                  Encerrada{label.closedAt ? ` em ${formatDateTimeBR(label.closedAt)}` : ''}{outcomeText(label) ? ` (${outcomeText(label)})` : ''}
                  {label.closedByName ? ` · ${label.closedByName}` : ''}
                </div>
              )}
              {step.kind === 'confirm' && (
                <>
                  {step.outcome === 'DESCARTADO' && step.reason && <div className="mt-2 text-base font-bold text-slate-600 sm:text-lg">Motivo: {REASON_LABEL[step.reason]}</div>}
                  <div className="mt-2 flex items-center gap-2 text-base font-bold text-slate-600 sm:text-lg">
                    {handlerToken ? <ShieldCheck className="h-5 w-5 text-emerald-600" /> : <User className="h-5 w-5 text-slate-500" />}
                    Responsável: {operator}
                  </div>
                </>
              )}
            </div>

            {fefoUsed && <FefoNotice large text={fefoUsed} className="mt-3" />}
            {step.kind === 'confirm' && <p className="mt-2 text-base font-semibold text-slate-600">Não dá para desfazer depois.</p>}

            {error && (
              <div role="alert" className="mt-3 flex items-start gap-3 rounded-2xl bg-rose-50 p-3 text-base font-bold text-rose-800 sm:p-4">
                <AlertTriangle className="h-9 w-9 shrink-0 rounded-md bg-rose-600 p-2 text-white" />
                <span className="min-w-0 break-words">{error}</span>
              </div>
            )}

            {step.kind === 'reason' ? (
              <div className="mt-4 flex flex-col gap-2 sm:gap-3">
                {actions.discardReasons.map((reason, index) => (
                  <button
                    key={reason} ref={index === 0 ? primaryRef : undefined} type="button" onClick={() => ask('DESCARTADO', reason)}
                    className="btn btn-outline h-16 text-lg font-extrabold sm:h-20 sm:text-xl"
                  >
                    {REASON_LABEL[reason]}
                  </button>
                ))}
                <button type="button" onClick={() => setStep({ kind: 'view' })} className="btn btn-ghost h-16 text-lg font-bold">Voltar</button>
              </div>
            ) : step.kind === 'confirm' ? (
              <div className="mt-4 flex gap-3">
                <button type="button" disabled={submitting} onClick={() => setStep({ kind: 'view' })} className="btn btn-outline h-16 flex-1 text-lg font-extrabold sm:h-20 sm:text-xl">Voltar</button>
                <button
                  ref={primaryRef} type="button" disabled={submitting} onClick={() => void confirm(step.outcome, step.reason)}
                  className={cn('btn h-16 flex-[2] gap-2 text-lg font-extrabold sm:h-20 sm:text-xl', step.outcome === 'DESCARTADO' ? 'btn-danger' : 'btn-accent')}
                >
                  {submitting ? <Spinner size="sm" className="text-white" /> : step.outcome === 'DESCARTADO' ? <Trash2 className="h-6 w-6" /> : <CheckCircle2 className="h-6 w-6" />}
                  {step.outcome === 'DESCARTADO' ? 'Confirmar descarte' : 'Confirmar uso'}
                </button>
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-2 sm:gap-3">
                {active && (
                  <div className={cn('grid gap-2 sm:gap-3', actions.used ? 'grid-cols-2' : 'grid-cols-1')}>
                    {/* Ainda no prazo: Usei e Descartei com o mesmo peso, Usei primeiro. Vencida: só Descartei, em destaque. */}
                    {actions.used && (
                      <button ref={primaryRef} type="button" onClick={() => ask('USADO')} className="btn btn-outline h-16 gap-2 text-lg font-extrabold sm:h-20 sm:text-xl">
                        <CheckCircle2 className="h-6 w-6" /> Usei
                      </button>
                    )}
                    <button ref={actions.used ? undefined : primaryRef} type="button" onClick={() => ask('DESCARTADO')} className={cn('btn h-16 gap-2 text-lg font-extrabold sm:h-20 sm:text-xl', actions.used ? 'btn-outline' : 'btn-danger')}>
                      <Trash2 className="h-6 w-6" /> Descartei
                    </button>
                  </div>
                )}
                {active && actions.split && (
                  <button
                    type="button"
                    onClick={() => navigate(`/totem/etiqueta/${label.productId}/dividir`, { state: { parentId: label.id } })}
                    className="btn btn-outline h-16 gap-2 text-lg font-extrabold sm:h-20 sm:text-xl"
                  >
                    <Scissors className="h-6 w-6" /> Dividir
                  </button>
                )}
                {active && !expired && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void reprint()}
                    className="btn btn-outline h-16 gap-2 text-lg font-extrabold sm:h-20 sm:text-xl"
                  >
                    {submitting ? <Spinner size="sm" /> : <Printer className="h-6 w-6" />} Reimprimir
                  </button>
                )}
                <button ref={active ? undefined : primaryRef} type="button" onClick={onClose} className="btn btn-ghost h-16 text-lg font-bold">Fechar</button>
              </div>
            )}
          </>
        )}
      </div>
      {confirmSheet}
    </div>
  );
}
