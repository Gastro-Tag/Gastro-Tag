import { useState } from 'react';
import { Hash } from 'lucide-react';
import { labelApi } from '@/services';
import { extractError } from '@/services/api';
import { Spinner } from '@/components/ui/Spinner';
import type { Label } from '@/types';
import { codeProblem, normalizeCode } from '@/utils/fefo';

/** Campo "Código" do histórico: acha a etiqueta pelas letras e números impressos nela (qualquer situação). */
export function CodeLookup({ onFound }: { onFound: (label: Label) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (busy) return;
    const problem = codeProblem(text);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError('');
    try {
      const { data } = await labelApi.byCode(normalizeCode(text));
      onFound(data.data);
      setText('');
    } catch (err) {
      setError(extractError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="print:hidden" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="flex items-center gap-2">
        <label className="relative">
          <span className="sr-only">Código da etiqueta</span>
          <Hash className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={text}
            onChange={(e) => { setText(normalizeCode(e.target.value)); setError(''); }}
            placeholder="Código da etiqueta"
            autoComplete="off" autoCapitalize="characters" spellCheck={false}
            aria-invalid={error !== ''} aria-describedby={error ? 'code-lookup-error' : undefined}
            className="input w-48 pl-10 font-mono text-xs uppercase tracking-wider"
          />
        </label>
        <button type="submit" className="btn btn-outline shadow-sm" disabled={busy || text === ''}>
          {busy && <Spinner size="sm" />}
          <span>Abrir</span>
        </button>
      </div>
      {error && <p id="code-lookup-error" role="alert" className="mt-1.5 max-w-xs text-xs font-semibold text-rose-700">{error}</p>}
    </form>
  );
}
