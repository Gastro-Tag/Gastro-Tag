/** Parse ISO date string without timezone shift */
export function parseDate(iso: string): Date {
  const [y, m, d] = iso.split('T')[0].split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Format date to Brazilian format DD/MM/YYYY */
export function formatBR(iso: string): string {
  if (!iso) return '';
  const d = parseDate(iso);
  return d.toLocaleDateString('pt-BR');
}

// Criado uma vez: montar o formatador a cada chamada pesa em listas grandes (relatório de até 2000 linhas).
const MANAUS_DATE_TIME = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Manaus' });

/** Format a timestamp consistently with the application's Manaus timezone. */
export function formatDateTimeBR(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return MANAUS_DATE_TIME.format(date);
}

// Fuso fixo: espelha o padrão de KITCHEN_TIME_ZONE no backend. Onde há `kitchenToday` do servidor (/auth/me), ele tem prioridade.
const KITCHEN_TIME_ZONE = 'America/Manaus';
const KITCHEN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: KITCHEN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Dia civil da cozinha (America/Manaus) como YYYY-MM-DD, independente do fuso do aparelho. */
export function kitchenDayOf(now: Date = new Date()): string {
  return KITCHEN_DAY.format(now);
}

/** Days between today (dia da cozinha) and a future/past date (negative = past) */
export function daysUntil(iso: string, today: string = kitchenDayOf()): number {
  return daysBetween(today, iso);
}

/** Quantos dias a etiqueta passou do descarte (0 se ainda não venceu). `today` é o dia da cozinha (YYYY-MM-DD). */
export function daysOverdue(discardAt: string, today: string = kitchenDayOf()): number {
  return Math.max(0, daysBetween(discardAt, today));
}

/** Validade de um LOTE fechado (estoque do fabricante), não da etiqueta do alimento aberto. */
export function daysUntilLabel(days: number): string {
  if (days < 0)  return `Lote vencido há ${Math.abs(days)} dia${Math.abs(days) !== 1 ? 's' : ''}`;
  if (days === 0) return 'Lote vence hoje';
  return `Lote vence em ${days} dia${days !== 1 ? 's' : ''}`;
}

/** Resumo dos lotes fechados ativos para os selos de status do produto (estoque, não etiqueta aberta). */
export function productStatusLabel(product: {
  computedStatus: string; daysUntilExpiry: number | null; expiredLotCount: number;
}): string {
  if (product.computedStatus === 'no_lot') return 'Sem lote';
  if (product.expiredLotCount > 0) {
    return `${product.expiredLotCount} lote${product.expiredLotCount !== 1 ? 's' : ''} vencido${product.expiredLotCount !== 1 ? 's' : ''}`;
  }
  return daysUntilLabel(product.daysUntilExpiry ?? 0);
}

export function statusFromDays(days: number): 'valid' | 'expiring' | 'expired' {
  if (days < 0)  return 'expired';
  if (days <= 7) return 'expiring';
  return 'valid';
}

/** Dias entre duas datas YYYY-MM-DD (to − from), sem depender do fuso do aparelho. */
export function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = toIso.slice(0, 10).split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

const WEEKDAYS_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'] as const;

/** Dia da semana (3 letras maiúsculas) de uma data YYYY-MM-DD, calendário UTC, sem depender do fuso do aparelho. Vazio se inválida. */
export function weekdayShort(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!match) return '';
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return '';
  return WEEKDAYS_SHORT[date.getUTCDay()];
}

const LONG_DAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Manaus' });

/** "Sexta-feira, 4 de dezembro": só a primeira letra maiúscula, como na escrita normal. */
export function formatLongDay(date: Date = new Date()): string {
  const text = LONG_DAY.format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
