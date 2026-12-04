import { describe, expect, it } from 'vitest';
import { daysOverdue, daysUntil, daysUntilLabel, formatLongDay, kitchenDayOf, productStatusLabel, weekdayShort } from './date';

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

describe('kitchenDayOf (fuso da cozinha)', () => {
  it('usa America/Manaus (UTC-4), não o fuso do aparelho', () => {
    // 02:00 UTC ainda é o dia anterior em Manaus.
    expect(kitchenDayOf(new Date('2026-12-03T02:00:00Z'))).toBe('2026-12-02');
    expect(kitchenDayOf(new Date('2026-12-03T04:00:00Z'))).toBe('2026-12-03');
    expect(kitchenDayOf(new Date('2026-12-03T23:30:00Z'))).toBe('2026-12-03');
  });
});

describe('daysUntil / daysOverdue', () => {
  it('conta a partir do dia da cozinha informado', () => {
    expect(daysUntil('2026-12-05', '2026-12-03')).toBe(2);
    expect(daysUntil('2026-12-03', '2026-12-03')).toBe(0);
    expect(daysUntil('2026-12-01', '2026-12-03')).toBe(-2);
  });
  it('atravessa virada de mês e de ano', () => {
    expect(daysUntil('2027-01-01', '2026-12-31')).toBe(1);
  });
  it('vencida só quando passou do descarte', () => {
    expect(daysOverdue('2026-12-03', '2026-12-03')).toBe(0);
    expect(daysOverdue('2026-12-04', '2026-12-03')).toBe(0);
    expect(daysOverdue('2026-12-02', '2026-12-03')).toBe(1);
    expect(daysOverdue('2026-11-29T00:00:00.000Z', '2026-12-03')).toBe(4);
  });
});

describe('formatLongDay', () => {
  it('só a primeira letra maiúscula', () => {
    expect(formatLongDay(new Date('2026-12-04T15:00:00Z'))).toBe('Sexta-feira, 4 de dezembro');
  });
});
