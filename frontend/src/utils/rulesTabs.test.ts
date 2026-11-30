import { describe, expect, it } from 'vitest';
import { nextRulesTab, parseRulesTab, showBlockingBadge } from './rulesTabs';

describe('parseRulesTab', () => {
  it('aceita as três abas e cai em "regras" no resto', () => {
    expect(parseRulesTab('regras')).toBe('regras');
    expect(parseRulesTab('sem-regra')).toBe('sem-regra');
    expect(parseRulesTab('ajustes')).toBe('ajustes');
    for (const value of [null, undefined, '', 'outra', 'SEM-REGRA']) expect(parseRulesTab(value)).toBe('regras');
  });
});

describe('nextRulesTab', () => {
  it('anda com as setas em círculo, Home e End', () => {
    expect(nextRulesTab('regras', 'ArrowRight')).toBe('sem-regra');
    expect(nextRulesTab('ajustes', 'ArrowRight')).toBe('regras');
    expect(nextRulesTab('regras', 'ArrowLeft')).toBe('ajustes');
    expect(nextRulesTab('sem-regra', 'Home')).toBe('regras');
    expect(nextRulesTab('sem-regra', 'End')).toBe('ajustes');
    expect(nextRulesTab('regras', 'Enter')).toBeNull();
  });
});

describe('showBlockingBadge', () => {
  it('só com exigência ligada e produtos sem regra', () => {
    expect(showBlockingBadge(true, 3)).toBe(true);
    expect(showBlockingBadge(true, 0)).toBe(false);
    expect(showBlockingBadge(false, 3)).toBe(false);
    expect(showBlockingBadge(undefined, 3)).toBe(false);
  });
});
