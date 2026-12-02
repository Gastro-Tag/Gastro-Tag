import { describe, expect, it } from 'vitest';
import { daysUntilLabel, productStatusLabel, weekdayShort } from './date';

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

describe('weekdayShort', () => {
  it('devolve o dia da semana em 3 letras maiúsculas pt-BR', () => {
    expect(weekdayShort('2026-12-06')).toBe('DOM');
    expect(weekdayShort('2026-12-07')).toBe('SEG');
    expect(weekdayShort('2026-12-08')).toBe('TER');
    expect(weekdayShort('2026-12-09')).toBe('QUA');
    expect(weekdayShort('2026-12-10')).toBe('QUI');
    expect(weekdayShort('2026-12-11')).toBe('SEX');
    expect(weekdayShort('2026-12-12')).toBe('SÁB');
  });
  it('aceita ISO com hora e não muda com o fuso', () => {
    expect(weekdayShort('2026-12-12T00:00:00.000Z')).toBe('SÁB');
  });
  it('ano bissexto e virada de ano', () => {
    expect(weekdayShort('2028-02-29')).toBe('TER');
    expect(weekdayShort('2026-12-31')).toBe('QUI');
  });
  it('data inválida devolve vazio', () => {
    expect(weekdayShort('')).toBe('');
    expect(weekdayShort('2026-02-30')).toBe('');
    expect(weekdayShort('abc')).toBe('');
  });
});
