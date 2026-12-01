import { useEffect, useRef } from 'react';
import { ShieldCheck, User } from 'lucide-react';
import { firstName } from '@/utils/totem';

interface Props {
  name: string;
  /** Operador confirmado por PIN (o token continua valendo; "Sim" não pede o PIN de novo). */
  verified: boolean;
  /** Complemento do contexto (ex.: "O nome sai na etiqueta e no registro."). */
  subtitle: string;
  onYes: () => void;
  onSwitch: () => void;
  onCancel: () => void;
}

/**
 * "Você é {nome}?" — aparece antes de gravar em nome do responsável salvo, depois de o totem
 * ficar parado. Fica acima das outras folhas (z-70, inclusive a de leitura fora da faixa).
 */
export function ConfirmOperatorSheet({ name, verified, subtitle, onYes, onSwitch, onCancel }: Props) {
  const yesRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    yesRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Confirmar responsável" data-confirm-operator>
      <div className="flex max-h-[100dvh] w-full max-w-xl flex-col overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start gap-3">
          {verified
            ? <ShieldCheck className="mt-1 h-8 w-8 shrink-0 text-emerald-600" aria-label="Operador confirmado por PIN" />
            : <User className="mt-1 h-8 w-8 shrink-0 text-slate-400" aria-hidden="true" />}
          <h2 className="min-w-0 flex-1 break-words text-2xl font-extrabold leading-tight text-charcoal-800 sm:text-3xl">Você é {name}?</h2>
        </div>
        <p className="mt-2 text-xl font-semibold text-slate-600">{subtitle}</p>
        <div className="mt-5 flex flex-col gap-3">
          <button
            ref={yesRef}
            type="button"
            onClick={onYes}
            className="btn btn-accent h-16 touch-manipulation text-xl font-extrabold sm:h-20 sm:text-2xl"
          >
            <span className="truncate">Sim, sou {firstName(name)}</span>
          </button>
          <button
            type="button"
            onClick={onSwitch}
            className="btn btn-outline h-16 touch-manipulation text-xl font-extrabold sm:h-20 sm:text-2xl"
          >
            Trocar responsável
          </button>
          <button type="button" onClick={onCancel} className="btn btn-ghost h-16 touch-manipulation text-xl font-bold">
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
