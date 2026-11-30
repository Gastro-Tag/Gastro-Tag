/** Abas da página /rules. A aba ativa vive na URL (?aba=...) para voltar e compartilhar. */
export type RulesTab = 'regras' | 'sem-regra' | 'ajustes';

export const RULES_TABS: readonly RulesTab[] = ['regras', 'sem-regra', 'ajustes'];

/** Valor desconhecido ou ausente cai em "regras" (nunca quebra). */
export function parseRulesTab(value: string | null | undefined): RulesTab {
  return (RULES_TABS as readonly string[]).includes(value ?? '') ? (value as RulesTab) : 'regras';
}

/** Próxima aba pelo teclado (setas, Home, End); null para outras teclas. */
export function nextRulesTab(current: RulesTab, key: string): RulesTab | null {
  const index = RULES_TABS.indexOf(current);
  if (key === 'ArrowRight') return RULES_TABS[(index + 1) % RULES_TABS.length];
  if (key === 'ArrowLeft') return RULES_TABS[(index - 1 + RULES_TABS.length) % RULES_TABS.length];
  if (key === 'Home') return RULES_TABS[0];
  if (key === 'End') return RULES_TABS[RULES_TABS.length - 1];
  return null;
}

/** O selo vermelho só aparece com a exigência ligada e produtos sem regra: o bloqueio não pode ficar escondido. */
export function showBlockingBadge(requireValidatedRule: boolean | undefined, missingProducts: number): boolean {
  return requireValidatedRule === true && missingProducts > 0;
}
