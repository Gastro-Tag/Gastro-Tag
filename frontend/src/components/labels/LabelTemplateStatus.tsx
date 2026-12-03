import { AlertTriangle, Printer } from 'lucide-react';
import { LABEL_TEMPLATE_NOT_CHOSEN_TEXT, LABEL_TEMPLATE_SOURCE_TEXT, getLabelTemplate } from '@/utils/labelTemplates';
import { useLabelTemplate } from '@/hooks/useLabelTemplate';
import { cn } from '@/utils/cn';

/** No totem quem lê é o operador, que não escolhe o modelo: diz a quem avisar. */
const OPERATOR_HINT = ' Avise o gerente.';

/** Modelo de etiqueta que vale e sua origem; destaca o aviso quando ninguém escolheu (impressão em A4). */
export function LabelTemplateStatus({ large = false, className }: { large?: boolean; className?: string }) {
  const { templateId, explicit, source } = useLabelTemplate();
  if (!explicit) {
    return (
      <p role="status" className={cn('flex items-start gap-2 notice font-bold', large ? 'p-3 text-base [@media(max-height:500px)]:p-1.5 [@media(max-height:500px)]:text-xs' : 'p-2.5 text-xs', className)}>
        <AlertTriangle className={cn('notice-ico', large && 'h-9 w-9 p-2 [@media(max-height:500px)]:h-[30px] [@media(max-height:500px)]:w-[30px] [@media(max-height:500px)]:p-1.5')} aria-hidden="true" />
        <span className="min-w-0">{LABEL_TEMPLATE_NOT_CHOSEN_TEXT}{large ? OPERATOR_HINT : ''}</span>
      </p>
    );
  }
  return (
    <p className={cn('flex items-center justify-center gap-1.5 font-semibold text-slate-600', large ? 'text-base [@media(max-height:500px)]:text-xs' : 'text-xs', className)}>
      <Printer className={large ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden="true" />
      <span>Etiqueta: {getLabelTemplate(templateId).name} ({LABEL_TEMPLATE_SOURCE_TEXT[source].toLowerCase()})</span>
    </p>
  );
}
