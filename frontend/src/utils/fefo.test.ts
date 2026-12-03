import { describe, expect, it } from 'vitest';
import { CODE_ROWS } from '@/components/totem/TouchKeyboard';
import {
  codeProblem, earlierLabel, formatDayMonth, newLabelWarning, normalizeCode, sortByDiscard, earlierWarning, isPastDiscard, dueState, codeActions, CODE_ALPHABET,
  type ActiveLabelSummary,
} from './fefo';

const item = (id: string, shortCode: string, discardAt: string, openedAt = '2026-12-01'): ActiveLabelSummary => ({
  id, shortCode, discardAt, openedAt, storageType: 'REFRIGERADO', lot: 'L1', expired: false,
});

describe('código da etiqueta', () => {
  it('normaliza espaços e caixa', () => {
    expect(normalizeCode(' ab c2 3de ')).toBe('ABC23DE');
  });
  it('aceita 8 caracteres do alfabeto', () => {
    expect(codeProblem('abcd2345')).toBeNull();
  });
  it('recusa vazio', () => {
    expect(codeProblem('  ')).toBe('Digite o código da etiqueta.');
  });
  it('recusa I, O, 0 e 1 e diz quais', () => {
    expect(codeProblem('ABCD0IO1')).toContain('“0”, “I”, “O”, “1”');
  });
  it('recusa tamanho diferente de 8', () => {
    expect(codeProblem('ABCD234')).toContain('8 caracteres');
    expect(codeProblem('ABCD23456')).toContain('9');
  });
});

describe('formatDayMonth', () => {
  it('troca YYYY-MM-DD por DD/MM', () => {
    expect(formatDayMonth('2026-12-05')).toBe('05/12');
    expect(formatDayMonth('2026-12-05T00:00:00.000Z')).toBe('05/12');
  });
});

describe('sortByDiscard', () => {
  it('descarte, depois abertura, depois código; não muda o original', () => {
    const list = [item('a', 'ZZZ', '2026-12-05'), item('b', 'BBB', '2026-12-03', '2026-12-02'), item('c', 'AAA', '2026-12-03', '2026-12-01')];
    expect(sortByDiscard(list).map((i) => i.id)).toEqual(['c', 'b', 'a']);
    expect(list[0].id).toBe('a');
  });
});

describe('newLabelWarning', () => {
  it('sem etiquetas: sem aviso', () => {
    expect(newLabelWarning([], 'REFRIGERADO')).toBeNull();
  });
  it('uma etiqueta', () => {
    expect(newLabelWarning([item('a', 'ABC23456', '2026-12-05')], 'REFRIGERADO'))
      .toBe('Já há 1 etiqueta aberta deste produto (Refrigerado): Cód ABC23456, descarte 05/12. Use essa primeiro.');
  });
  it('várias: cita a que vence antes, mesmo fora de ordem', () => {
    expect(newLabelWarning([item('a', 'LATE2222', '2026-12-09'), item('b', 'SOON3333', '2026-12-04')], 'REFRIGERADO'))
      .toBe('Já há 2 etiquetas abertas deste produto (Refrigerado); a que vence antes: Cód SOON3333, descarte 04/12. Use essa primeiro.');
  });
  it('geladeira e freezer não concorrem', () => {
    const frozen = { ...item('f', 'FRZ22222', '2026-12-03'), storageType: 'CONGELADO' as const };
    expect(newLabelWarning([frozen], 'REFRIGERADO')).toBeNull();
    expect(newLabelWarning([frozen, item('a', 'ABC23456', '2026-12-05')], 'REFRIGERADO')).toContain('Cód ABC23456');
    expect(newLabelWarning([frozen], 'CONGELADO')).toContain('(Congelado)');
  });
  it('vencida nunca é recomendada: vira "descarte-a"', () => {
    const old = { ...item('a', 'OLD22222', '2026-11-28'), expired: true };
    expect(newLabelWarning([old], 'REFRIGERADO')).toBe('Cód OLD22222 está vencida (28/11): descarte-a.');
    const text = newLabelWarning([old, item('b', 'NEW22222', '2026-12-05')], 'REFRIGERADO', 2)!;
    expect(text).toContain('Já há 1 etiqueta aberta deste produto (Refrigerado): Cód NEW22222');
    expect(text).toContain('Cód OLD22222 está vencida (28/11): descarte-a.');
  });
  it('usa o total do servidor (já do armazenamento) quando a lista foi cortada', () => {
    expect(newLabelWarning([item('a', 'ABC23456', '2026-12-05')], 'REFRIGERADO', 35)).toContain('Já há 35 etiquetas abertas');
  });
});

describe('earlierLabel / earlierWarning', () => {
  const current = { id: 'cur', discardAt: '2026-12-06', storageType: 'REFRIGERADO' as const };
  it('sem outras: nada', () => {
    expect(earlierLabel([], current)).toBeNull();
    expect(earlierWarning([item('cur', 'CUR22222', '2026-12-06')], current)).toBeNull();
  });
  it('outra com descarte igual ou posterior: nada', () => {
    expect(earlierWarning([item('x', 'XXX22222', '2026-12-06'), item('y', 'YYY22222', '2026-12-08')], current)).toBeNull();
  });
  it('a própria etiqueta nunca conta', () => {
    expect(earlierLabel([item('cur', 'CUR22222', '2026-12-01')], current)).toBeNull();
  });
  it('outro armazenamento não conta', () => {
    expect(earlierWarning([{ ...item('x', 'XXX22222', '2026-12-01'), storageType: 'CONGELADO' }], current)).toBeNull();
  });
  it('compara só o dia: current em ISO e descarte igual não avisa', () => {
    const iso = { id: 'cur', discardAt: '2026-12-06T00:00:00.000Z', storageType: 'REFRIGERADO' as const };
    expect(earlierWarning([item('x', 'XXX22222', '2026-12-06')], iso)).toBeNull();
    expect(earlierWarning([item('x', 'XXX22222', '2026-12-05')], iso)).toContain('Cód XXX22222');
  });
  it('vencida não é "use primeiro": pede o descarte', () => {
    expect(earlierWarning([{ ...item('x', 'OLD22222', '2026-11-28'), expired: true }], current))
      .toBe('Cód OLD22222 está vencida (28/11): descarte-a.');
    expect(earlierLabel([{ ...item('x', 'OLD22222', '2026-11-28'), expired: true }], current)).toBeNull();
  });
  it('mostra a que vence mais cedo entre as anteriores, com o armazenamento', () => {
    expect(earlierWarning([item('x', 'XXX22222', '2026-12-04'), item('y', 'YYY22222', '2026-12-02')], current))
      .toBe('A etiqueta Cód YYY22222 (Refrigerado) vence antes (02/12). Use primeiro a que vence antes.');
  });
});

describe('isPastDiscard', () => {
  it('compara com o hoje da cozinha', () => {
    expect(isPastDiscard('2026-12-01', '2026-12-02', '2026-12-09')).toBe(true);
    expect(isPastDiscard('2026-12-02', '2026-12-02', '2026-12-09')).toBe(false);
    expect(isPastDiscard('2026-12-03T00:00:00.000Z', '2026-12-02', '2026-12-09')).toBe(false);
  });
  it('sem o hoje da cozinha usa o do aparelho', () => {
    expect(isPastDiscard('2026-12-01', null, '2026-12-02')).toBe(true);
    expect(isPastDiscard('2026-12-02', undefined, '2026-12-02')).toBe(false);
  });
});

describe('dueState / codeActions', () => {
  it('situação pelo dia da cozinha (ISO também)', () => {
    expect(dueState('2026-12-01', '2026-12-02', 'x')).toBe('expired');
    expect(dueState('2026-12-02T00:00:00.000Z', '2026-12-02', 'x')).toBe('today');
    expect(dueState('2026-12-03', '2026-12-02', 'x')).toBe('future');
    expect(dueState('2026-12-02', null, '2026-12-03')).toBe('expired');
  });
  it('vencida: só Descartei, por prazo vencido', () => {
    expect(codeActions('expired')).toEqual({ used: false, split: false, discardReasons: ['PRAZO_VENCIDO'] });
  });
  it('vence hoje: Usei e Descartei por prazo vencido, sem dividir', () => {
    expect(codeActions('today')).toEqual({ used: true, split: false, discardReasons: ['PRAZO_VENCIDO'] });
  });
  it('futura: Usei e Dividir; Descartei pede o motivo (sem OUTRO nem prazo vencido)', () => {
    expect(codeActions('future')).toEqual({ used: true, split: true, discardReasons: ['ALTERACAO_SENSORIAL', 'EMBALAGEM_DANIFICADA'] });
  });
});

describe('teclado do código', () => {
  it('tem exatamente o alfabeto do código, sem repetir', () => {
    const keys = CODE_ROWS.flat();
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort().join('')).toBe([...CODE_ALPHABET].sort().join(''));
  });
});
