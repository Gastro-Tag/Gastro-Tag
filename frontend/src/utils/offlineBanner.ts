// Faixa fixa "Sem rede" do totem: só aparece quando a queda parece real, para um soluço de rede não assustar.
// Lógica pura e separada de utils/outage.ts (que mede a queda para a contingência e não é alterada por aqui).

/** Falhas de rede seguidas que bastam para mostrar a faixa. */
export const BANNER_MIN_FAILURES = 2;
/** Ou o tempo desde a primeira falha (sem resposta OK no meio). */
export const BANNER_DELAY_MS = 15_000;

export interface OfflineBannerState { failures: number; firstFailureAt: number | null }

/** Ao abrir o totem não há falha vista: um valor antigo guardado no aparelho não acende a faixa. */
export const NO_FAILURES: OfflineBannerState = { failures: 0, firstFailureAt: null };

export function registerFailure(state: OfflineBannerState, now: number): OfflineBannerState {
  return { failures: state.failures + 1, firstFailureAt: state.firstFailureAt ?? now };
}

export function shouldShowBanner(state: OfflineBannerState, now: number): boolean {
  if (state.failures >= BANNER_MIN_FAILURES) return true;
  // Relógio que voltou para trás (now < início) não mostra nada.
  return state.firstFailureAt !== null && now - state.firstFailureAt >= BANNER_DELAY_MS;
}

/** Quanto falta (ms) para a faixa aparecer só pelo tempo; null se já não há o que esperar. */
export function msUntilBanner(state: OfflineBannerState, now: number): number | null {
  if (state.firstFailureAt === null || shouldShowBanner(state, now)) return null;
  return Math.max(0, BANNER_DELAY_MS - (now - state.firstFailureAt));
}
