import { describe, expect, it } from 'vitest';
import { BANNER_DELAY_MS, NO_FAILURES, msUntilBanner, registerFailure, shouldShowBanner } from './offlineBanner';

describe('faixa "Sem rede"', () => {
  it('começa escondida, mesmo com queda antiga guardada no aparelho', () => {
    expect(shouldShowBanner(NO_FAILURES, 1_000)).toBe(false);
  });
  it('uma falha isolada não mostra; a segunda seguida mostra', () => {
    const one = registerFailure(NO_FAILURES, 1_000);
    expect(shouldShowBanner(one, 1_500)).toBe(false);
    expect(shouldShowBanner(registerFailure(one, 2_000), 2_000)).toBe(true);
  });
  it('uma falha só mostra depois de ~15 s desde a primeira', () => {
    const one = registerFailure(NO_FAILURES, 10_000);
    expect(shouldShowBanner(one, 10_000 + BANNER_DELAY_MS - 1)).toBe(false);
    expect(shouldShowBanner(one, 10_000 + BANNER_DELAY_MS)).toBe(true);
    expect(msUntilBanner(one, 12_000)).toBe(BANNER_DELAY_MS - 2_000);
    expect(msUntilBanner(one, 10_000 + BANNER_DELAY_MS)).toBeNull();
  });
  it('mantém o início da primeira falha e ignora relógio que voltou', () => {
    const two = registerFailure(registerFailure(NO_FAILURES, 5_000), 9_000);
    expect(two.firstFailureAt).toBe(5_000);
    expect(shouldShowBanner(registerFailure(NO_FAILURES, 5_000), 1_000)).toBe(false);
  });
  it('sem falhas não há o que esperar', () => {
    expect(msUntilBanner(NO_FAILURES, 1_000)).toBeNull();
  });
});
