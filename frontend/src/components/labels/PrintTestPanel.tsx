import { useState } from 'react';
import { Printer } from 'lucide-react';
import { useLabelTemplate } from '@/hooks/useLabelTemplate';
import { LABEL_TEMPLATE_SOURCE_TEXT, getLabelTemplate } from '@/utils/labelTemplates';
import { printTestLabel } from '@/utils/printLabel';
import { PRINTER_HELP_NOTE, PRINTER_HELP_TITLE, printerHelpItems } from '@/utils/printerHelp';
import { cn } from '@/utils/cn';

/** "Imprimir teste" + modelo que vai sair + ajuda expansível. A etiqueta de teste nunca é gravada nem chama a API. */
export function PrintTestPanel({ large = false, className }: { large?: boolean; className?: string }) {
  const { templateId, source } = useLabelTemplate();
  const template = getLabelTemplate(templateId);
  const [error, setError] = useState('');

  function handlePrint() {
    setError('');
    try {
      printTestLabel();
    } catch {
      setError('Não foi possível abrir a impressão. Recarregue a página e tente de novo.');
    }
  }

  return (
    <div className={cn('space-y-2', large ? 'text-base' : 'text-xs', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" onClick={handlePrint} className={cn('btn btn-outline', large ? 'h-14 text-lg' : 'min-h-11')}>
          <Printer className={large ? 'h-5 w-5' : 'h-4 w-4'} aria-hidden="true" /> Imprimir teste
        </button>
        <span className={cn('font-semibold text-slate-600', large && 'text-sm')}>Sai no modelo: {template.name} ({LABEL_TEMPLATE_SOURCE_TEXT[source].toLowerCase()})</span>
      </div>
      {error && <p role="alert" className="font-bold text-rose-600">{error}</p>}
      <details className="group">
        <summary className={cn('flex min-h-11 cursor-pointer items-center font-bold text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', large && 'text-base')}>
          {PRINTER_HELP_TITLE}
        </summary>
        <ul className={cn('list-disc space-y-1 pl-5 text-slate-600', large && 'text-sm')}>
          {printerHelpItems(template).map((item) => <li key={item}>{item}</li>)}
        </ul>
        <p className="mt-2 text-slate-500">{PRINTER_HELP_NOTE}</p>
      </details>
    </div>
  );
}
