import type { CorrectiveAction, EquipmentToday, TemperatureStorageType } from '@/types';
import { TEMP_MAX, TEMP_MIN, formatTemperatureShort, parseTemperature } from '@/utils/temperature';

export const NO_READING_TODAY = 'Sem leitura hoje';

/** Faixa do equipamento em texto: "2 °C a 5 °C" (só descreve a faixa cadastrada). */
export function equipmentRangeText(min: number, max: number): string {
  return `${formatTemperatureShort(min)} a ${formatTemperatureShort(max)}`;
}

/** 4 → "4"; -18 → "−18"; 4.5 → "4,5" (sem unidade, para compor "min a max °C"). */
function plain(value: number): string {
  return String(value).replace('-', '−').replace('.', ',');
}

/** Aviso do totem quando a leitura sai da faixa: não bloqueia, só manda avisar o responsável. */
export function outOfRangeMessage(min: number, max: number): string {
  return `Fora da faixa (${plain(min)} a ${plain(max)} °C): avise o responsável`;
}

/** A leitura está fora da faixa cadastrada do equipamento (limites inclusivos, como no servidor)? */
export function isReadingOutOfRange(temperature: number, min: number, max: number): boolean {
  return temperature < min || temperature > max;
}

/** Segunda confirmação do totem antes de gravar uma leitura fora da faixa. */
export function outOfRangeConfirmText(temperature: number, min: number, max: number): string {
  return `${formatTemperatureShort(temperature)} está fora da faixa (${plain(min)} a ${plain(max)} °C). Confirma a leitura?`;
}

/** Começo do rascunho do teclado: congelado sempre é negativo, então já vem com "-"; refrigerado vem vazio. */
export function readingInitialValue(storageType: TemperatureStorageType): string {
  return storageType === 'CONGELADO' ? '-' : '';
}

/** Equipamento ainda sem nenhuma leitura no dia da cozinha. */
export function missingToday(item: Pick<EquipmentToday, 'readingsToday'>): boolean {
  return item.readingsToday === 0;
}

export function countMissingToday(items: Pick<EquipmentToday, 'readingsToday'>[]): number {
  return items.filter(missingToday).length;
}

/**
 * Leitura digitada: o mesmo parse da etiqueta (sinal negativo, vírgula, −50..30),
 * mas recusa mais de uma casa decimal em vez de arredondar em silêncio (a leitura tem que ser a medida).
 */
export function parseReading(raw: string): number | null {
  const text = raw.trim().replace(/[−‒–]/g, '-').replace(',', '.');
  const decimals = text.split('.')[1];
  if (decimals !== undefined && decimals.replace(/\s*°?\s*c\s*$/i, '').length > 1) return null;
  return parseTemperature(raw);
}

export const READING_INVALID_MESSAGE = `Digite a temperatura medida, de ${TEMP_MIN} a ${TEMP_MAX} °C, com no máximo uma casa decimal.`;

export const EQUIPMENT_STORAGE_LABEL: Record<TemperatureStorageType, string> = {
  REFRIGERADO: 'Refrigerado',
  CONGELADO: 'Congelado',
};

export interface EquipmentFormValues {
  name: string;
  storageType: TemperatureStorageType;
  min: string;
  max: string;
}

export type EquipmentFormResult =
  | { ok: true; value: { name: string; storageType: TemperatureStorageType; minTemperature: number; maxTemperature: number } }
  | { ok: false; error: string };

/** Valida o cadastro. A faixa começa vazia: não há padrão inventado. */
export function validateEquipmentForm(form: EquipmentFormValues): EquipmentFormResult {
  const name = form.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2) return { ok: false, error: 'Informe o nome do equipamento.' };
  if (name.length > 60) return { ok: false, error: 'O nome pode ter no máximo 60 caracteres.' };
  const min = parseReading(form.min);
  const max = parseReading(form.max);
  if (min === null || max === null) {
    return { ok: false, error: `Informe a temperatura mínima e a máxima, de ${TEMP_MIN} a ${TEMP_MAX} °C, com no máximo uma casa decimal.` };
  }
  if (min > max) return { ok: false, error: 'A mínima não pode ser maior que a máxima.' };
  return { ok: true, value: { name, storageType: form.storageType, minTemperature: min, maxTemperature: max } };
}


// ── Ação corretiva (leitura fora da faixa) ───────────────
/** Ordem dos botões (totem e painel). */
export const CORRECTIVE_ACTIONS: CorrectiveAction[] = ['AJUSTEI_TERMOSTATO', 'TRANSFERI_ITENS', 'DESCARTEI_ITENS', 'CHAMEI_MANUTENCAO'];

export const CORRECTIVE_ACTION_LABEL: Record<CorrectiveAction, string> = {
  AJUSTEI_TERMOSTATO: 'Ajustei o termostato',
  TRANSFERI_ITENS: 'Transferi os itens',
  DESCARTEI_ITENS: 'Descartei os itens',
  CHAMEI_MANUTENCAO: 'Chamei a manutenção',
};

export const CORRECTIVE_NOTE_MAX = 200;
export const ACTION_PENDING_LABEL = 'Ação pendente';

/** Rótulo da ação; valor desconhecido (servidor mais novo) não quebra a tela. */
export function correctiveActionLabel(action: string | null | undefined): string | null {
  if (!action) return null;
  return CORRECTIVE_ACTION_LABEL[action as CorrectiveAction] ?? action;
}

/** Leitura fora da faixa sem ação registrada. */
export function isActionPending(reading: { outOfRange: boolean; correctiveAction?: string | null; correctiveActionExpected?: boolean }): boolean {
  return reading.outOfRange && reading.correctiveActionExpected !== false && !reading.correctiveAction;
}

/** Leitura fora da faixa de antes do recurso de ação corretiva (não conta como pendente). */
export function isBeforeActionFeature(reading: { outOfRange: boolean; correctiveAction?: string | null; correctiveActionExpected?: boolean }): boolean {
  return reading.outOfRange && reading.correctiveActionExpected === false && !reading.correctiveAction;
}

/** Texto da ação devolvida pelo servidor; se for outra que a tocada (reenvio já gravado antes), avisa. */
export function recordedActionText(returned: string, touched?: string): string {
  const label = correctiveActionLabel(returned);
  return touched && touched !== returned ? `${label} (registrada antes)` : `${label}`;
}

/** Pergunta do totem ao confirmar uma leitura fora da faixa. */
export function correctiveQuestionText(temperature: number, min: number, max: number): string {
  return `${formatTemperatureShort(temperature)} está fora da faixa (${plain(min)} a ${plain(max)} °C). O que você fez?`;
}

/** Observação opcional: apara; vazia vira undefined (não envia); acima do limite devolve erro. */
export function normalizeCorrectiveNote(raw: string): { ok: true; value: string | undefined } | { ok: false; error: string } {
  const text = raw.trim();
  if (text.length > CORRECTIVE_NOTE_MAX) return { ok: false, error: `A observação pode ter no máximo ${CORRECTIVE_NOTE_MAX} caracteres.` };
  return { ok: true, value: text || undefined };
}

/** "N sem ação" no resumo do período; null quando zero ou ausente. */
export function withoutActionText(count: number | undefined): string | null {
  if (!count || count <= 0) return null;
  return `${count} sem ação`;
}

/** Aviso de "pendente hoje" no card do equipamento. */
export function pendingTodayText(count: number | undefined): string | null {
  if (!count || count <= 0) return null;
  return count === 1 ? '1 leitura sem ação, registre no painel' : `${count} leituras sem ação, registre no painel`;
}

/** Separa ativos e desativados (a lista vem com `all=true`), mantendo a ordem recebida. */
export function splitEquipment<T extends { active: boolean }>(items: T[]): { active: T[]; inactive: T[] } {
  return { active: items.filter((item) => item.active), inactive: items.filter((item) => !item.active) };
}

export const inactiveSectionTitle = (count: number): string => `Desativados (${count})`;
