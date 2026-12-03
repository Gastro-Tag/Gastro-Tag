export type ToastKind = 'success' | 'error' | 'warning' | 'info';

/**
 * Quanto tempo o aviso fica na tela (ms).
 * Erro fica 20 s (a pessoa precisa ler; fecha antes se ela fechar); os demais crescem com o tamanho do texto.
 */
export const ERROR_MAX_MS = 20_000;
export const MAX_TOASTS = 3;

/** Fila limitada: entra o novo, o mais antigo sai. Mesma mensagem repetida substitui a anterior. */
export function pushToast<T extends { message: string; type: ToastKind }>(queue: T[], next: T): T[] {
  return [...queue.filter((t) => !(t.message === next.message && t.type === next.type)), next].slice(-MAX_TOASTS);
}

export function toastDuration(type: ToastKind, message: string): number {
  if (type === 'error') return ERROR_MAX_MS;
  const reading = Math.min(20_000, Math.max(4_000, message.length * 60));
  return type === 'warning' ? Math.min(20_000, reading * 2) : reading;
}
