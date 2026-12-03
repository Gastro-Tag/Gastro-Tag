import { AlertTriangle } from 'lucide-react';
import { cn } from '@/utils/cn';

/** Aviso amarelo de FEFO (primeiro a vencer, primeiro a sair). Só informa: nunca bloqueia nem atrasa nada. */
export function FefoNotice({ text, large = false, className }: { text: string | null; large?: boolean; className?: string }) {
  if (!text) return null;
  return large ? (
    <div role="status" className={cn('flex items-start gap-3 rounded-2xl bg-amber-50 p-3 text-base font-semibold text-amber-900 sm:p-4 sm:text-lg', className)}>
      <AlertTriangle className="h-9 w-9 shrink-0 rounded-md bg-amber-600 p-2 text-white" aria-hidden="true" />
      <span className="min-w-0 break-words">{text}</span>
    </div>
  ) : (
    <div role="status" className={cn('notice flex items-start gap-2 p-3 text-xs font-semibold', className)}>
      <AlertTriangle className="notice-ico" aria-hidden="true" />
      <span className="min-w-0">{text}</span>
    </div>
  );
}
