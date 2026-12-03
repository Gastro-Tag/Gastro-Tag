import React, { createContext, useContext, useEffect, ReactNode } from 'react';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { useToast, Toast, ToastType } from '@/hooks/useToast';
import { cn } from '@/utils/cn';

// ── Context ──────────────────────────────────────────────
interface ToastContextValue {
  toast: (message: string, type?: ToastType) => void;
}
const ToastContext = createContext<ToastContextValue>({ toast: () => {} });

export function useToastContext() {
  return useContext(ToastContext);
}

// ── Provider ─────────────────────────────────────────────
export function ToastProvider({ children, subscribeNavigation }: { children: ReactNode; subscribeNavigation?: (onChange: () => void) => () => void }) {
  const { toasts, toast, dismiss, clearErrors } = useToast();
  useEffect(() => subscribeNavigation?.(clearErrors), [subscribeNavigation, clearErrors]);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {/* Portal */}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[9999] flex flex-col gap-2.5 sm:inset-x-auto sm:bottom-6 sm:right-6 print:hidden">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ── Item ─────────────────────────────────────────────────
const icons: Record<ToastType, React.ElementType> = {
  success: CheckCircle2,
  error:   AlertCircle,
  warning: AlertTriangle,
  info:    Info,
};

const styles: Record<ToastType, { iconColor: string; border: string }> = {
  success: { iconColor: 'text-emerald-600', border: 'border-slate-200' },
  error:   { iconColor: 'text-rose-600',    border: 'border-slate-200' },
  warning: { iconColor: 'text-amber-600',   border: 'border-slate-200' },
  info:    { iconColor: 'text-sky-600',     border: 'border-slate-200' },
};

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const Icon = icons[toast.type];
  const style = styles[toast.type];

  return (
    <div
      role={toast.type === 'error' ? 'alert' : 'status'}
      className={cn(
        'pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-2xl shadow-card-lg bg-white border',
        'w-full min-w-0 max-w-sm break-words text-sm font-semibold text-charcoal-800 sm:min-w-[280px]',
        toast.type === 'error' ? 'border-rose-300' : style.border,
      )}
    >
      <Icon className={cn('mt-0.5 w-4 h-4 shrink-0', style.iconColor)} />
      <span className="flex-1 leading-snug">{toast.message}</span>
      <button
        onClick={() => onDismiss(toast.id)}
        className="-my-1 -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:text-charcoal-800 hover:bg-slate-100 transition-colors"
        aria-label="Fechar notificação"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
