import { create } from 'zustand';
import {
  clearOperator, clearOperatorNeedsConfirm, getHandlerToken, getOperatorNeedsConfirm, markOperatorNeedsConfirm, getOperator, getRecentOperators, rememberOperator, rememberVerifiedOperator,
} from '@/utils/totem';

interface TotemState {
  operator: string;
  /** Token do operador confirmado por PIN (vazio com nome digitado). Só espelha o localStorage. */
  handlerToken: string;
  recents: string[];
  /** O responsável salvo precisa ser reconfirmado ("Você é X?") antes de gravar em nome dele. */
  needsConfirm: boolean;
  operatorSheetOpen: boolean;
  /** Nome digitado, sem PIN. */
  setOperator: (name: string) => void;
  /** Operador que confirmou o PIN no servidor. */
  setVerifiedOperator: (operator: { id: string; name: string }, handlerToken: string, expiresAt: string) => void;
  /** O servidor recusou o token: esquece o operador e pede de novo. */
  invalidateOperator: () => void;
  syncOperator: () => void;
  /** Totem voltou ao início por inatividade: passa a perguntar. */
  markNeedsConfirm: () => void;
  /** "Sim, sou eu". */
  confirmOperator: () => void;
  openOperatorSheet: () => void;
  closeOperatorSheet: () => void;
}

export const useTotemStore = create<TotemState>((set) => ({
  operator: getOperator(),
  handlerToken: getHandlerToken(),
  recents: getRecentOperators(),
  needsConfirm: getOperatorNeedsConfirm(),
  operatorSheetOpen: false,

  setOperator: (name) => {
    rememberOperator(name);
    set({ operator: getOperator(), handlerToken: getHandlerToken(), recents: getRecentOperators(), needsConfirm: false, operatorSheetOpen: false });
  },
  setVerifiedOperator: (operator, handlerToken, expiresAt) => {
    rememberVerifiedOperator(operator, handlerToken, expiresAt);
    set({ operator: getOperator(), handlerToken: getHandlerToken(), needsConfirm: false, operatorSheetOpen: false });
  },
  invalidateOperator: () => {
    clearOperator();
    set({ operator: '', handlerToken: '', needsConfirm: false, operatorSheetOpen: true });
  },
  // Aplica a expiração do turno com o totem aberto, sem precisar recarregar a página.
  syncOperator: () => set((state) => {
    const operator = getOperator();
    const handlerToken = getHandlerToken();
    const needsConfirm = getOperatorNeedsConfirm();
    return operator === state.operator && handlerToken === state.handlerToken && needsConfirm === state.needsConfirm
      ? state : { operator, handlerToken, needsConfirm };
  }),
  markNeedsConfirm: () => {
    markOperatorNeedsConfirm();
    set({ needsConfirm: getOperatorNeedsConfirm() });
  },
  confirmOperator: () => {
    clearOperatorNeedsConfirm();
    set({ needsConfirm: false });
  },
  openOperatorSheet: () => set({ operatorSheetOpen: true }),
  closeOperatorSheet: () => set({ operatorSheetOpen: false }),
}));
