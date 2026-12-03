/**
 * Há algo preenchido numa tela do totem (validade, lote, temperatura, etiqueta de origem, texto num teclado)?
 * As telas ligam o sinal (cada uma com a sua origem); o TotemShell só pergunta "Ainda está aí?" quando há alguma.
 */
const sources = new Set<string>();
let warned = false;

export function setIdleDraft(value: boolean, source = 'page'): void {
  if (value) sources.add(source);
  else sources.delete(source);
}

export function hasIdleDraft(): boolean {
  return sources.size > 0;
}

/** O "Ainda está aí?" apareceu durante esta etiqueta: o tempo parado distorceria o `flowMs`. */
export function markIdleWarned(): void {
  warned = true;
}

export function resetIdleWarned(): void {
  warned = false;
}

/** `flowMs` só é enviado se o aviso não apareceu no fluxo. */
export function flowMsUnlessWarned(ms: number | undefined): number | undefined {
  return warned ? undefined : ms;
}

/** Segundos que faltam (arredonda para cima, nunca negativo). */
export function warnSecondsLeft(startedAt: number, now: number, totalMs: number): number {
  return Math.max(0, Math.ceil((totalMs - (now - startedAt)) / 1000));
}
