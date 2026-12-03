import type { DiscardReason, Label, LabelOutcome, StorageType } from '@/types';

export const OUTCOME_LABEL: Record<LabelOutcome, string> = {
  USADO: 'Usado',
  DESCARTADO: 'Descartado',
  CANCELADO: 'Cancelado',
};

export const REASON_LABEL: Record<DiscardReason, string> = {
  PRAZO_VENCIDO: 'Prazo vencido',
  ALTERACAO_SENSORIAL: 'Alteração sensorial',
  EMBALAGEM_DANIFICADA: 'Embalagem danificada',
  OUTRO: 'Outro',
};

export const REASON_OPTIONS = Object.keys(REASON_LABEL) as DiscardReason[];

/** Texto do destino: "Descartado · Prazo vencido". Vazio para etiqueta ativa. */
export function outcomeText(label: Pick<Label, 'status' | 'outcome' | 'discardReason'>): string {
  if (label.status !== 'ENCERRADA' || !label.outcome) return '';
  const reason = label.outcome === 'DESCARTADO' && label.discardReason ? ` · ${REASON_LABEL[label.discardReason]}` : '';
  return `${OUTCOME_LABEL[label.outcome]}${reason}`;
}

/** Nome completo do armazenamento nas telas do painel (o totem usa os nomes curtos de `utils/totem.ts`). */
export const STORAGE_FULL_LABEL: Record<StorageType, string> = {
  REFRIGERADO: 'Refrigerado',
  CONGELADO: 'Congelado',
  AMBIENTE: 'Ambiente',
};

/** "Ainda não impressa", "Impressa 1 vez", "Impressa 3 vezes". */
export function printCountText(count: number | null | undefined): string {
  const n = count ?? 0;
  if (n <= 0) return 'Ainda não impressa';
  return `Impressa ${n} ${n === 1 ? 'vez' : 'vezes'}`;
}
