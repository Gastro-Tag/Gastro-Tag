import { describe, expect, it } from 'vitest';
import { diasText, labelExpiredText, pluralize } from './vencimento';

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

describe('pluralize', () => {
  it('singular só para 1', () => {
    expect(pluralize(1, 'medição', 'medições')).toBe('1 medição');
    expect(pluralize(0, 'medição', 'medições')).toBe('0 medições');
    expect(pluralize(2, 'etiqueta', 'etiquetas')).toBe('2 etiquetas');
  });
});
