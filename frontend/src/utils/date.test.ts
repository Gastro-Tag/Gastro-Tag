import { describe, expect, it } from 'vitest';
import { daysUntilLabel, productStatusLabel } from './date';

describe('daysUntilLabel (lote)', () => {
  it('vencido', () => {
    expect(daysUntilLabel(-1)).toBe('Lote vencido há 1 dia');
    expect(daysUntilLabel(-4)).toBe('Lote vencido há 4 dias');
  });
  it('hoje', () => expect(daysUntilLabel(0)).toBe('Lote vence hoje'));
  it('futuro', () => {
    expect(daysUntilLabel(1)).toBe('Lote vence em 1 dia');
    expect(daysUntilLabel(4)).toBe('Lote vence em 4 dias');
  });
});

describe('productStatusLabel', () => {
  it('sem lote', () => {
    expect(productStatusLabel({ computedStatus: 'no_lot', daysUntilExpiry: null, expiredLotCount: 0 })).toBe('Sem lote');
  });
  it('lotes vencidos', () => {
    expect(productStatusLabel({ computedStatus: 'expired', daysUntilExpiry: -2, expiredLotCount: 1 })).toBe('1 lote vencido');
    expect(productStatusLabel({ computedStatus: 'expired', daysUntilExpiry: -2, expiredLotCount: 3 })).toBe('3 lotes vencidos');
  });
  it('dias até o lote vencer', () => {
    expect(productStatusLabel({ computedStatus: 'expiring', daysUntilExpiry: 4, expiredLotCount: 0 })).toBe('Lote vence em 4 dias');
  });
});
