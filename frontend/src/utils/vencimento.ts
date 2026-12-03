/** "1 dia", "3 dias": o plural certo em todas as telas. */
export function diasText(days: number): string {
  return `${days} ${days === 1 ? 'dia' : 'dias'}`;
}

/** Etiqueta (alimento aberto) já vencida. Para o lote fechado, use `daysUntilLabel` (utils/date.ts). */
export function labelExpiredText(daysOverdue: number): string {
  return `Vencida há ${diasText(Math.max(1, Math.abs(daysOverdue)))}`;
}

/** "1 medição", "3 medições": quantidade com o plural certo. */
export function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
