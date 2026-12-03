import { describe, expect, it } from 'vitest';
import { diasText, labelExpiredText } from './vencimento';

describe('diasText', () => {
  it('singular só para 1', () => {
    expect(diasText(1)).toBe('1 dia');
    expect(diasText(0)).toBe('0 dias');
    expect(diasText(4)).toBe('4 dias');
  });
});

describe('labelExpiredText', () => {
  it('usa o mesmo texto no painel e no totem', () => {
    expect(labelExpiredText(1)).toBe('Vencida há 1 dia');
    expect(labelExpiredText(-4)).toBe('Vencida há 4 dias');
  });
});
