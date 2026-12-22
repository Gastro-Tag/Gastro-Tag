import { getRandomValues } from 'node:crypto';

/** Quantos dias para trás a data de abertura pode ir (MAX_BACKDATE_DAYS, padrão 2). */
export const MAX_BACKDATE_DAYS = readMaxBackdateDays();

function readMaxBackdateDays(): number {
  const raw = process.env.MAX_BACKDATE_DAYS;
  if (raw === undefined || raw.trim() === '') return 2;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error('MAX_BACKDATE_DAYS deve ser um número inteiro maior ou igual a 0.');
  }
  return value;
}

/** Fuso da cozinha (KITCHEN_TIME_ZONE, padrão America/Manaus). Um por instalação. */
export function kitchenTimeZone(): string {
  return process.env.KITCHEN_TIME_ZONE || 'America/Manaus';
}

/** Recusa subir com fuso inválido: um erro de digitação só apareceria ao calcular a primeira etiqueta. */
export function assertKitchenTimeZone(): void {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: kitchenTimeZone() });
  } catch {
    throw new Error('KITCHEN_TIME_ZONE inválido. Use um nome como America/Manaus ou America/Sao_Paulo.');
  }
}

/** dd/mm/aaaa de uma data sem horário (meia-noite UTC). */
export function formatDateBR(date: Date): string {
  const iso = date.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** dd/mm/aaaa HH:mm de um instante, no fuso da cozinha. */
export function formatKitchenDateTime(date: Date): string {
  const timeZone = kitchenTimeZone();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

/** Adiciona N dias a uma Date e retorna nova Date */
export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/**
 * Adiciona N meses a uma data (meia-noite UTC). Dia que não existe no mês de destino vira o último
 * dia dele (31/01 + 1 mês = 28 ou 29/02).
 */
export function addMonths(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}

/** Dias corridos entre duas datas (meia-noite UTC); negativo se `to` vem antes de `from`. */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

/** Retorna número de dias até a data (negativo = vencido) */
export function daysUntil(date: Date): number {
  const now = kitchenToday();
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return Math.round((d.getTime() - now.getTime()) / 86_400_000);
}

/** Dia da cozinha (meia-noite UTC) de um instante; sem instante, o de agora. */
export function kitchenToday(at: Date = new Date()): Date {
  const timeZone = kitchenTimeZone();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return new Date(Date.UTC(part('year'), part('month') - 1, part('day')));
}

export function kitchenDayStartInstant(date = kitchenToday()): Date {
  const timeZone = kitchenTimeZone();
  const guess = new Date(date);
  guess.setUTCHours(0, 0, 0, 0);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(guess);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  const displayedAsUtc = Date.UTC(
    part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'),
  );
  return new Date(guess.getTime() + guess.getTime() - displayedAsUtc);
}

export function getExpiryStatus(date: Date): 'valid' | 'expiring' | 'expired' {
  const days = daysUntil(date);
  if (days < 0) return 'expired';
  if (days <= 7) return 'expiring';
  return 'valid';
}

export type ProductLotStatus = ReturnType<typeof getExpiryStatus> | 'no_lot';

/** Lote criado pela migration com a validade antiga do produto: falta conferir com o estoque real. */
export const PENDING_LOT_CODE = 'SEM-LOTE';

/** Resume os lotes ativos. Lote vencido tem prioridade: ainda há algo para descartar. */
export function summarizeLots(lots: { code: string; expiryDate: Date }[]) {
  const statuses = lots.map((lot) => ({ date: lot.expiryDate, status: getExpiryStatus(lot.expiryDate) }));
  const usable = statuses
    .filter((lot) => lot.status !== 'expired')
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const expiredLotCount = statuses.length - usable.length;
  const next = usable[0] ?? null;
  const computedStatus: ProductLotStatus = statuses.length === 0
    ? 'no_lot'
    : expiredLotCount > 0 ? 'expired' : next!.status;

  return {
    nextExpiryDate: next?.date ?? null,
    daysUntilExpiry: next ? daysUntil(next.date) : null,
    expiredLotCount,
    pendingLotCount: lots.filter((lot) => lot.code === PENDING_LOT_CODE).length,
    computedStatus,
  };
}

/**
 * Início (instante) da semana móvel da cozinha: 7 dias contando hoje (hoje − 6, à meia-noite da cozinha),
 * a mesma janela padrão de `metrics` e do relatório. Usado no dashboard e no filtro "Recentes" de produtos.
 */
export function kitchenWeekAgo(): Date {
  const today = kitchenToday();
  today.setUTCDate(today.getUTCDate() - 6);
  return kitchenDayStartInstant(today);
}

/** Alfabeto do código curto: sem 0/O e 1/I, que se confundem no papel. A busca pelo código aceita só ele. */
export const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SHORT_CODE_LENGTH = 8;

/**
 * Sorteia um código curto de 8 caracteres (gerador criptográfico). 256 é múltiplo de 32 (tamanho do alfabeto),
 * então o resto da divisão não favorece nenhum caractere. A unicidade é garantida pelo banco (`shortCode` único).
 */
export function generateShortCode(): string {
  const bytes = getRandomValues(new Uint8Array(SHORT_CODE_LENGTH));
  let code = '';
  for (const byte of bytes) code += SHORT_CODE_ALPHABET[byte % SHORT_CODE_ALPHABET.length];
  return code;
}
