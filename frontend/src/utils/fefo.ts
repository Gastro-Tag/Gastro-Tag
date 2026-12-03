import type { DiscardReason, StorageType } from '@/types';

/** Etiqueta ATIVA do produto, como devolve `GET /labels/active-by-product/:productId`. */
export interface ActiveLabelSummary {
  id: string;
  shortCode: string;
  /** YYYY-MM-DD */
  discardAt: string;
  openedAt: string;
  storageType: StorageType;
  lot: string;
  /** Descarte antes do hoje da cozinha (calculado pelo servidor). */
  expired: boolean;
}

/** Mesmo alfabeto de `generateShortCode` no servidor (sem I, O, 0 e 1). */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

/** Tira espaços e passa para maiúsculas. */
export function normalizeCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

/** Mensagem de erro (pt-BR) se o texto não pode ser um código de etiqueta; null se está ok para consultar. */
export function codeProblem(raw: string): string | null {
  const code = normalizeCode(raw);
  if (code === '') return 'Digite o código da etiqueta.';
  const invalid = Array.from(new Set(code.split('').filter((char) => !CODE_ALPHABET.includes(char))));
  if (invalid.length > 0) {
    return `O código não usa ${invalid.map((char) => `“${char}”`).join(', ')}. Confira a etiqueta (não há I, O, 0 nem 1).`;
  }
  if (code.length !== CODE_LENGTH) return `O código tem ${CODE_LENGTH} caracteres; você digitou ${code.length}.`;
  return null;
}

/** "YYYY-MM-DD" para "DD/MM" (sem fuso: lê o texto). */
export function formatDayMonth(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return match ? `${match[3]}/${match[2]}` : date;
}

/** Só o dia (YYYY-MM-DD): o item do active-by-product vem assim e `Label.discardAt` vem em ISO completo. */
const day = (value: string): string => value.slice(0, 10);

/** Ordem de uso: descarte mais próximo primeiro; empate pela abertura e pelo código (estável). */
export function sortByDiscard<T extends Pick<ActiveLabelSummary, 'discardAt' | 'openedAt' | 'shortCode'>>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    day(a.discardAt).localeCompare(day(b.discardAt)) || day(a.openedAt).localeCompare(day(b.openedAt)) || a.shortCode.localeCompare(b.shortCode));
}

const STORAGE_TEXT: Record<StorageType, string> = { REFRIGERADO: 'Refrigerado', CONGELADO: 'Congelado', AMBIENTE: 'Ambiente' };

function expiredText(item: ActiveLabelSummary): string {
  return `Cód ${item.shortCode} está vencida (${formatDayMonth(item.discardAt)}): descarte-a.`;
}

/**
 * Aviso ao gerar uma etiqueta: já há etiquetas ativas do mesmo produto no MESMO armazenamento
 * (geladeira e freezer não concorrem). Etiqueta vencida nunca é recomendada: vira "descarte-a".
 * `total` é o `meta.total` do servidor (já filtrado pelo armazenamento); a lista vem limitada a 20.
 */
export function newLabelWarning(items: ActiveLabelSummary[], storageType: StorageType, total?: number): string | null {
  const same = items.filter((item) => item.storageType === storageType);
  const expired = same.filter((item) => item.expired);
  const live = same.filter((item) => !item.expired);
  const parts: string[] = [];
  if (live.length > 0) {
    const count = Math.max((total ?? same.length) - expired.length, live.length);
    const first = sortByDiscard(live)[0];
    const noun = count === 1 ? 'etiqueta aberta' : 'etiquetas abertas';
    const which = count === 1 ? ':' : '; a que vence antes:';
    parts.push(`Já há ${count} ${noun} deste produto (${STORAGE_TEXT[storageType]})${which} Cód ${first.shortCode}, descarte ${formatDayMonth(first.discardAt)}. Use essa primeiro.`);
  }
  if (expired.length > 0) parts.push(expiredText(sortByDiscard(expired)[0]));
  return parts.length === 0 ? null : parts.join(' ');
}

type Current = { id: string; discardAt: string; storageType: StorageType };

/** Outra etiqueta ATIVA e NÃO vencida do mesmo produto e armazenamento com descarte anterior ao desta (a mais cedo), ou null. Descarte igual não conta. */
export function earlierLabel(items: ActiveLabelSummary[], current: Current): ActiveLabelSummary | null {
  const earlier = items.filter((item) => item.id !== current.id && !item.expired && item.storageType === current.storageType && day(item.discardAt) < day(current.discardAt));
  return earlier.length === 0 ? null : sortByDiscard(earlier)[0];
}

/**
 * Aviso ao usar ou dividir uma etiqueta: outra do mesmo produto e armazenamento vence antes
 * ou, se só houver vencida, pede para descartá-la. Nunca recomenda usar uma vencida.
 */
export function earlierWarning(items: ActiveLabelSummary[], current: Current): string | null {
  const other = earlierLabel(items, current);
  if (other) return `A etiqueta Cód ${other.shortCode} (${STORAGE_TEXT[other.storageType]}) vence antes (${formatDayMonth(other.discardAt)}). Use primeiro a que vence antes.`;
  const expired = items.filter((item) => item.id !== current.id && item.expired && item.storageType === current.storageType);
  return expired.length > 0 ? expiredText(sortByDiscard(expired)[0]) : null;
}

/** Descarte antes do hoje da cozinha. Sem o "hoje" do servidor, cai no dia do aparelho. */
export function isPastDiscard(discardAt: string, kitchenToday: string | null | undefined, deviceToday: string): boolean {
  return day(discardAt) < (kitchenToday ?? deviceToday);
}

export type DueState = 'expired' | 'today' | 'future';

export function dueState(discardAt: string, kitchenToday: string | null | undefined, deviceToday: string): DueState {
  const today = kitchenToday ?? deviceToday;
  const date = day(discardAt);
  return date < today ? 'expired' : date === today ? 'today' : 'future';
}

/** Ações da folha do código no totem. Nunca grava motivo falso: vencida/hoje descartam por PRAZO_VENCIDO; futura pergunta o motivo (OUTRO fica só no painel, pois exige nota). */
export function codeActions(state: DueState): { used: boolean; split: boolean; discardReasons: DiscardReason[] } {
  if (state === 'expired') return { used: false, split: false, discardReasons: ['PRAZO_VENCIDO'] };
  if (state === 'today') return { used: true, split: false, discardReasons: ['PRAZO_VENCIDO'] };
  return { used: true, split: true, discardReasons: ['ALTERACAO_SENSORIAL', 'EMBALAGEM_DANIFICADA'] };
}
