// Dono do fuso da cozinha (KITCHEN_TIME_ZONE do servidor, um por instalação, recebido em GET /auth/me).
// Fica no localStorage para valer antes da primeira resposta e com o totem sem servidor. Nunca lança.

export const DEFAULT_KITCHEN_TIME_ZONE = 'America/Manaus';
export const KITCHEN_TIME_ZONE_KEY = 'gastrotag:kitchen-time-zone';

let current: string | null = null;

function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function getKitchenTimeZone(): string {
  if (current) return current;
  let stored: string | null = null;
  try { stored = localStorage.getItem(KITCHEN_TIME_ZONE_KEY); } catch { /* sem armazenamento: vale o padrão */ }
  current = isValidTimeZone(stored) ? stored : DEFAULT_KITCHEN_TIME_ZONE;
  return current;
}

/** Valor ausente ou inválido (servidor antigo) é ignorado: mantém o fuso atual. */
export function setKitchenTimeZone(value: unknown): void {
  if (!isValidTimeZone(value)) return;
  current = value;
  try { localStorage.setItem(KITCHEN_TIME_ZONE_KEY, value); } catch { /* vale só até recarregar */ }
}

/** Formatador no fuso da cozinha, criado uma vez e refeito só quando o fuso muda (listas grandes). */
export function kitchenFormatter(locale: string, options: Intl.DateTimeFormatOptions): () => Intl.DateTimeFormat {
  let zone = '';
  let formatter: Intl.DateTimeFormat;
  return () => {
    const next = getKitchenTimeZone();
    if (next !== zone) {
      formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: next });
      zone = next;
    }
    return formatter;
  };
}

const WALL_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
};

/** Relógio de parede de um instante num fuso, como YYYY-MM-DDTHH:mm (formato do `datetime-local`). */
export function wallTimeOf(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { ...WALL_OPTIONS, timeZone }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** Instante de um horário de parede (YYYY-MM-DDTHH:mm) num fuso; null se a data ou a hora não existir. */
export function instantOfWallTime(value: string, timeZone: string): Date | null {
  const target = Date.parse(`${value.slice(0, 16)}:00Z`);
  if (Number.isNaN(target)) return null;
  const offsetAt = (time: number) => Date.parse(`${wallTimeOf(new Date(time), timeZone)}:00Z`) - time;
  // Duas passadas: a segunda corrige a virada de horário de verão.
  const first = target - offsetAt(target);
  return new Date(target - offsetAt(first));
}
