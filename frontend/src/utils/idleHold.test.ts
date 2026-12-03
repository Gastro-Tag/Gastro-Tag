import { afterEach, describe, expect, it } from 'vitest';
import { IDLE_HOLD_MS, holdIdleReturn, isIdleReturnHeld } from './idleHold';

afterEach(() => holdIdleReturn(false));

describe('idleHold', () => {
  it('segura a volta por até 5 min e depois libera', () => {
    holdIdleReturn(true, 1_000);
    expect(isIdleReturnHeld(1_000 + IDLE_HOLD_MS - 1)).toBe(true);
    expect(isIdleReturnHeld(1_000 + IDLE_HOLD_MS)).toBe(false);
  });
  it('soltar libera na hora', () => {
    holdIdleReturn(true, 1_000);
    holdIdleReturn(false);
    expect(isIdleReturnHeld(1_001)).toBe(false);
  });
});
