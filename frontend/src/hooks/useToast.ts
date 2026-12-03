import { useState, useCallback } from 'react';
import { pushToast, toastDuration } from '@/utils/toast';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id:      string;
  message: string;
  type:    ToastType;
}

let nextToastId = 0;

export function useToast() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((message: string, type: ToastType = 'info') => {
    const id = String(++nextToastId);
    // Mesmo aviso repetido não empilha: o novo substitui o anterior.
    setToasts((prev) => pushToast(prev, { id, message, type }));
    // Erro fica até 20 s (ou até a pessoa fechar); os outros somem num tempo proporcional ao texto.
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), toastDuration(type, message));
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Ao trocar de tela, erros da tela anterior não fazem mais sentido (confirmações de sucesso ficam).
  const clearErrors = useCallback(() => {
    setToasts((prev) => prev.filter((t) => t.type !== 'error'));
  }, []);

  return { toasts, toast: push, dismiss, clearErrors };
}
