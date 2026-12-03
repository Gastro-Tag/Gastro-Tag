import { useOutletContext } from 'react-router';

/** O que o TotemShell compartilha com as telas do totem (rede e contadores da fila de contingência). */
export interface TotemOutletContext {
  /** Faixa "Sem rede" ativa: o servidor está fora do ar. */
  offline: boolean;
  pending: number;
  rejected: number;
  refreshCounts: () => void;
}

const FALLBACK: TotemOutletContext = { offline: false, pending: 0, rejected: 0, refreshCounts: () => undefined };

export function useTotemContext(): TotemOutletContext {
  return useOutletContext<TotemOutletContext | undefined>() ?? FALLBACK;
}
