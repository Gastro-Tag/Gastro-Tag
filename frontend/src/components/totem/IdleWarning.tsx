import { useEffect, useRef, useState } from 'react';
import { Timer } from 'lucide-react';
import { warnSecondsLeft } from '@/utils/idleDraft';

/**
 * "Ainda está aí?": só aparece quando a tela tem dados preenchidos que a volta ao início apagaria.
 * Fecha no clique da própria camada (que cobre a tela) ou do botão, nunca no pointerdown da janela:
 * assim o toque não vira clique no que está embaixo. Esc e Enter também continuam.
 */
export function IdleWarning({ totalMs, onContinue }: { totalMs: number; onContinue: () => void }) {
  const startedAt = useRef(Date.now());
  const [seconds, setSeconds] = useState(() => warnSecondsLeft(startedAt.current, Date.now(), totalMs));
  const button = useRef<HTMLButtonElement>(null);
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    button.current?.focus();
    const id = window.setInterval(() => setSeconds(warnSecondsLeft(startedAt.current, Date.now(), totalMs)), 250);
    function onKey(event: KeyboardEvent) {
      // Espaço fica com o botão (o clique sai no keyup, ainda com o foco nele).
      if (event.key === ' ') return;
      event.preventDefault();
      event.stopPropagation();
      onContinueRef.current();
    }
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, [totalMs]);

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4"
      role="alertdialog" aria-modal="true" aria-labelledby="idle-warning-title"
      onClick={onContinue}
    >
      <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <Timer className="mx-auto h-12 w-12 text-amber-600" aria-hidden="true" />
        <h2 id="idle-warning-title" className="mt-3 text-2xl font-extrabold">Ainda está aí?</h2>
        <p className="mt-2 text-lg font-semibold text-slate-600" aria-live="polite">
          Voltando ao início em {seconds}s. O que você preencheu será apagado.
        </p>
        <button
          ref={button}
          type="button"
          onClick={onContinue}
          className="btn btn-accent mt-5 h-16 w-full touch-manipulation text-xl font-extrabold"
        >
          Continuar
        </button>
      </div>
    </div>
  );
}
