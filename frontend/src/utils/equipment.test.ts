import { describe, expect, it } from 'vitest';
import {
  ACTION_PENDING_LABEL, CORRECTIVE_ACTIONS, CORRECTIVE_ACTION_LABEL, correctiveActionLabel, correctiveQuestionText, isActionPending, normalizeCorrectiveNote, pendingTodayText, withoutActionText, isBeforeActionFeature, recordedActionText,
  countMissingToday, equipmentRangeText, isReadingOutOfRange, missingToday, outOfRangeConfirmText, outOfRangeMessage,
  parseReading, readingInitialValue, validateEquipmentForm,
} from './equipment';

describe('texto de faixa', () => {
  it('formata a faixa com sinal e vírgula', () => {
    expect(equipmentRangeText(2, 5)).toBe('2 °C a 5 °C');
    expect(equipmentRangeText(-25, -18)).toBe('−25 °C a −18 °C');
    expect(equipmentRangeText(0.5, 4.5)).toBe('0,5 °C a 4,5 °C');
  });
  it('monta o aviso de fora da faixa', () => {
    expect(outOfRangeMessage(2, 5)).toBe('Fora da faixa (2 a 5 °C): avise o responsável');
    expect(outOfRangeMessage(-25, -18)).toBe('Fora da faixa (−25 a −18 °C): avise o responsável');
  });
});

describe('confirmação de leitura fora da faixa', () => {
  it('limites são inclusivos', () => {
    expect(isReadingOutOfRange(5, 2, 5)).toBe(false);
    expect(isReadingOutOfRange(2, 2, 5)).toBe(false);
    expect(isReadingOutOfRange(5.1, 2, 5)).toBe(true);
    expect(isReadingOutOfRange(-14, -25, -18)).toBe(true);
    expect(isReadingOutOfRange(-20, -25, -18)).toBe(false);
  });
  it('monta a pergunta com vírgula e sinal', () => {
    expect(outOfRangeConfirmText(7.5, 2, 5)).toBe('7,5 °C está fora da faixa (2 a 5 °C). Confirma a leitura?');
    expect(outOfRangeConfirmText(-10, -25, -18)).toBe('−10 °C está fora da faixa (−25 a −18 °C). Confirma a leitura?');
  });
  it('congelado começa com sinal negativo; refrigerado vazio', () => {
    expect(readingInitialValue('CONGELADO')).toBe('-');
    expect(readingInitialValue('REFRIGERADO')).toBe('');
    expect(parseReading('-')).toBeNull();
    expect(parseReading('-18')).toBe(-18);
  });
});

describe('sem leitura hoje', () => {
  it('só conta quem tem zero leituras no dia', () => {
    expect(missingToday({ readingsToday: 0 })).toBe(true);
    expect(missingToday({ readingsToday: 1 })).toBe(false);
    expect(countMissingToday([{ readingsToday: 0 }, { readingsToday: 3 }, { readingsToday: 0 }])).toBe(2);
    expect(countMissingToday([])).toBe(0);
  });
});

describe('parseReading', () => {
  it('aceita negativo, vírgula e uma casa', () => {
    expect(parseReading('4')).toBe(4);
    expect(parseReading('-18,5')).toBe(-18.5);
    expect(parseReading('−18')).toBe(-18);
    expect(parseReading('4.5')).toBe(4.5);
  });
  it('recusa vazio, texto, fora de -50..30 e mais de uma casa', () => {
    expect(parseReading('')).toBeNull();
    expect(parseReading('-')).toBeNull();
    expect(parseReading('abc')).toBeNull();
    expect(parseReading('31')).toBeNull();
    expect(parseReading('-51')).toBeNull();
    expect(parseReading('4,25')).toBeNull();
  });
});

describe('validateEquipmentForm', () => {
  const base = { name: ' Geladeira  1 ', storageType: 'REFRIGERADO' as const, min: '2', max: '5' };
  it('normaliza e converte', () => {
    expect(validateEquipmentForm(base)).toEqual({
      ok: true, value: { name: 'Geladeira 1', storageType: 'REFRIGERADO', minTemperature: 2, maxTemperature: 5 },
    });
  });
  it('exige nome e faixa preenchida (sem padrão)', () => {
    expect(validateEquipmentForm({ ...base, name: ' ' }).ok).toBe(false);
    expect(validateEquipmentForm({ ...base, min: '' }).ok).toBe(false);
    expect(validateEquipmentForm({ ...base, max: '' }).ok).toBe(false);
  });
  it('recusa mínima maior que a máxima', () => {
    expect(validateEquipmentForm({ ...base, min: '6', max: '5' }).ok).toBe(false);
    expect(validateEquipmentForm({ ...base, min: '5', max: '5' }).ok).toBe(true);
  });
});

describe('ação corretiva', () => {
  it('tem os 4 rótulos pt-BR na ordem do contrato', () => {
    expect(CORRECTIVE_ACTIONS.map((a) => CORRECTIVE_ACTION_LABEL[a])).toEqual([
      'Ajustei o termostato', 'Transferi os itens', 'Descartei os itens', 'Chamei a manutenção',
    ]);
    expect(correctiveActionLabel('TRANSFERI_ITENS')).toBe('Transferi os itens');
    expect(correctiveActionLabel(null)).toBeNull();
    expect(correctiveActionLabel('NOVA')).toBe('NOVA');
    expect(ACTION_PENDING_LABEL).toBe('Ação pendente');
  });
  it('pendente só se fora da faixa e sem ação', () => {
    expect(isActionPending({ outOfRange: true, correctiveAction: null })).toBe(true);
    expect(isActionPending({ outOfRange: true })).toBe(true);
    expect(isActionPending({ outOfRange: true, correctiveAction: 'DESCARTEI_ITENS' })).toBe(false);
    expect(isActionPending({ outOfRange: false, correctiveAction: null })).toBe(false);
  });
  it('leitura de antes do recurso não é pendente', () => {
    expect(isActionPending({ outOfRange: true, correctiveAction: null, correctiveActionExpected: false })).toBe(false);
    expect(isActionPending({ outOfRange: true, correctiveAction: null, correctiveActionExpected: true })).toBe(true);
    expect(isBeforeActionFeature({ outOfRange: true, correctiveAction: null, correctiveActionExpected: false })).toBe(true);
    expect(isBeforeActionFeature({ outOfRange: true, correctiveAction: null })).toBe(false);
  });
  it('avisa quando a ação devolvida não é a tocada', () => {
    expect(recordedActionText('TRANSFERI_ITENS', 'TRANSFERI_ITENS')).toBe('Transferi os itens');
    expect(recordedActionText('TRANSFERI_ITENS', 'DESCARTEI_ITENS')).toBe('Transferi os itens (registrada antes)');
    expect(recordedActionText('TRANSFERI_ITENS')).toBe('Transferi os itens');
  });
  it('monta a pergunta do totem', () => {
    expect(correctiveQuestionText(7.5, 2, 5)).toBe('7,5 °C está fora da faixa (2 a 5 °C). O que você fez?');
    expect(correctiveQuestionText(-10, -25, -18)).toBe('−10 °C está fora da faixa (−25 a −18 °C). O que você fez?');
  });
  it('normaliza a observação', () => {
    expect(normalizeCorrectiveNote('  ')).toEqual({ ok: true, value: undefined });
    expect(normalizeCorrectiveNote(' porta aberta ')).toEqual({ ok: true, value: 'porta aberta' });
    expect(normalizeCorrectiveNote('a'.repeat(200))).toEqual({ ok: true, value: 'a'.repeat(200) });
    expect(normalizeCorrectiveNote('a'.repeat(201)).ok).toBe(false);
  });
  it('textos de contador', () => {
    expect(withoutActionText(0)).toBeNull();
    expect(withoutActionText(undefined)).toBeNull();
    expect(withoutActionText(3)).toBe('3 sem ação');
    expect(pendingTodayText(1)).toBe('1 leitura sem ação, registre no painel');
    expect(pendingTodayText(2)).toBe('2 leituras sem ação, registre no painel');
    expect(pendingTodayText(0)).toBeNull();
  });
});

import { inactiveSectionTitle, splitEquipment } from './equipment';

describe('equipamentos desativados', () => {
  it('separa ativos e desativados mantendo a ordem', () => {
    const list = [{ id: 'a', active: true }, { id: 'b', active: false }, { id: 'c', active: true }, { id: 'd', active: false }];
    const { active, inactive } = splitEquipment(list);
    expect(active.map((e) => e.id)).toEqual(['a', 'c']);
    expect(inactive.map((e) => e.id)).toEqual(['b', 'd']);
  });
  it('título da seção traz a contagem', () => {
    expect(inactiveSectionTitle(0)).toBe('Desativados (0)');
    expect(inactiveSectionTitle(3)).toBe('Desativados (3)');
  });
});
