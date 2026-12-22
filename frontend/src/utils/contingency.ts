import { instantOfWallTime, wallTimeOf } from './kitchenTimeZone';
import type { ContingencyOutcome, ContingencyPreview, ContingencyRecord, ContingencyRecordDTO, DiscardReason, StorageType } from '@/types';

// Lógica pura do formulário "Lançar etiqueta de papel" (contingência). Não imprime nada; o servidor calcula o descarte.

export interface ContingencyForm {
  productId: string;
  storageType: StorageType;
  lot: string;
  originalExpiryDate: string;  // YYYY-MM-DD
  openedAtLocal: string;       // valor de <input type="datetime-local">
  responsibleName: string;
  paperRef: string;
  outcome: ContingencyOutcome;
  discardReason: DiscardReason | '';
  note: string;
  outageId: string;
}

export const EMPTY_CONTINGENCY_FORM: ContingencyForm = {
  productId: '', storageType: 'REFRIGERADO', lot: '', originalExpiryDate: '', openedAtLocal: '',
  responsibleName: '', paperRef: '', outcome: 'EM_USO', discardReason: '', note: '', outageId: '',
};

export const CONTINGENCY_OUTCOME_LABEL: Record<ContingencyOutcome, string> = {
  EM_USO: 'Ainda em uso',
  USADO: 'Usado',
  DESCARTADO: 'Descartado',
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Data/hora no formato do `datetime-local`. Sem `timeZone`, usa o relógio do aparelho. */
export function toLocalInput(date: Date, timeZone?: string): string {
  if (timeZone) return wallTimeOf(date, timeZone);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `datetime-local` para ISO UTC; null se vazio ou inválido. Sem `timeZone`, o valor é lido no relógio do aparelho. */
export function localInputToIso(value: string, timeZone?: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  const local = new Date(value);
  if (Number.isNaN(local.getTime())) return null;
  const date = timeZone ? instantOfWallTime(value, timeZone) : local;
  return date ? date.toISOString() : null;
}

const OTHER_NOTE_MIN = 3;

/** Primeiro erro do formulário (mensagem curta em pt-BR) ou null se está pronto para calcular/registrar. */
export function validateContingencyForm(form: ContingencyForm, now: Date = new Date(), timeZone?: string): string | null {
  if (!form.productId) return 'Escolha o produto.';
  if (!form.lot.trim()) return 'Informe o lote.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.originalExpiryDate)) return 'Informe a validade do fabricante.';
  const openedIso = localInputToIso(form.openedAtLocal, timeZone);
  if (!openedIso) return 'Informe a data e a hora da abertura.';
  if (new Date(openedIso).getTime() > now.getTime() + 60_000) return 'A abertura não pode estar no futuro.';
  if (!form.responsibleName.trim()) return 'Informe o responsável da folha.';
  if (form.outcome === 'DESCARTADO') {
    if (!form.discardReason) return 'Informe o motivo do descarte.';
    if (form.discardReason === 'OUTRO' && form.note.trim().length < OTHER_NOTE_MIN) return 'Descreva o motivo na observação (mínimo 3 caracteres).';
  }
  return null;
}

/** Corpo da API. Chame só depois de `validateContingencyForm` devolver null. */
export function buildContingencyDTO(form: ContingencyForm, timeZone?: string): ContingencyRecordDTO {
  const openedAt = localInputToIso(form.openedAtLocal, timeZone);
  if (!openedAt) throw new Error('Data de abertura inválida.');
  return {
    productId: form.productId,
    storageType: form.storageType,
    lot: form.lot.trim(),
    originalExpiryDate: form.originalExpiryDate,
    openedAt,
    responsibleName: form.responsibleName.trim(),
    paperRef: form.paperRef.trim() || undefined,
    note: form.note.trim() || undefined,
    outcome: form.outcome,
    discardReason: form.outcome === 'DESCARTADO' && form.discardReason ? form.discardReason : undefined,
    outageId: form.outageId || undefined,
  };
}

/** Linhas do resultado do "Calcular": regra e aviso de vencido. */
export function previewSummary(preview: ContingencyPreview): { ruleText: string; warning: string | null } {
  const ruleText = preview.rule.validated
    ? `Regra validada${preview.rule.version ? ` (v${preview.rule.version})` : ''}${preview.rule.source ? ` · ${preview.rule.source}` : ''}`
    : 'sem regra validada';
  return { ruleText, warning: preview.expired ? 'Já venceu: registre como descartado ou usado.' : null };
}

/** "Em uso" com cálculo já vencido não é aceito pelo servidor; evita o envio inútil. */
export function blocksEmUso(preview: ContingencyPreview | null, outcome: ContingencyOutcome): boolean {
  return outcome === 'EM_USO' && !!preview?.expired;
}

/** Diferença acima da qual o relógio do tablet é apontado ao gerente. */
export const DEVICE_CLOCK_SKEW_MS = 5 * 60_000;

/**
 * Aviso de relógio errado a partir de `deviceClockSkewMs` (relógio do tablet menos o do servidor no envio).
 * Só registros do totem trazem o campo. É para o gerente conferir o relógio; não corrige nenhum horário.
 */
export function clockSkewText(record: Pick<ContingencyRecord, 'deviceClockSkewMs'>): string | null {
  const skew = record.deviceClockSkewMs;
  if (typeof skew !== 'number' || !Number.isFinite(skew) || Math.abs(skew) <= DEVICE_CLOCK_SKEW_MS) return null;
  const minutes = Math.round(Math.abs(skew) / 60_000);
  return `Relógio do tablet ${skew > 0 ? 'adiantado' : 'atrasado'} ${minutes} min`;
}

export const isFromTotem = (record: Pick<ContingencyRecord, 'origin'>): boolean => record.origin === 'TOTEM';
