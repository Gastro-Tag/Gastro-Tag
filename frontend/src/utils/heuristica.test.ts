import { describe, expect, it } from 'vitest';
import { printBlockReason, storageOptions } from './totem';
import { MAX_TOASTS, pushToast, toastDuration } from './toast';
import { flowMsUnlessWarned, hasIdleDraft, markIdleWarned, resetIdleWarned, setIdleDraft, warnSecondsLeft } from './idleDraft';
import { PIN_LOCK_HINT, pinErrorText } from './pinError';

describe('printBlockReason (S5)', () => {
  const base = { hasSource: true, preview: 'ok' as const };
  it('diz o que falta, na ordem em que a pessoa resolve', () => {
    expect(printBlockReason({ ...base, hasSource: false, preview: 'loading' })).toBe('Escolha a embalagem em mãos');
    expect(printBlockReason({ ...base, preview: 'loading' })).toMatch(/Calculando/);
    expect(printBlockReason({ ...base, preview: 'error' })).toMatch(/aviso acima/);
    expect(printBlockReason({ ...base, preview: 'error', ruleRequired: true })).toMatch(/chame o gerente/);
    expect(printBlockReason({ ...base, expiryPending: true })).toMatch(/Conferi na embalagem/);
  });
  it('sem bloqueio nem durante o envio, não explica nada', () => {
    expect(printBlockReason(base)).toBeNull();
    expect(printBlockReason({ hasSource: false, preview: 'loading', submitting: true })).toBeNull();
  });
});

describe('toastDuration (S9)', () => {
  it('erro fica 20 s, no máximo (fecha antes se a pessoa fechar)', () => {
    expect(toastDuration('error', 'Temperatura acima da faixa permitida pela regra.')).toBe(20_000);
  });
  it('fila de avisos limitada a 3, o mais antigo sai, repetido substitui', () => {
    let queue: { id: string; message: string; type: 'error' | 'info' }[] = [];
    for (const n of [1, 2, 3, 4]) queue = pushToast(queue, { id: String(n), message: `m${n}`, type: 'error' });
    expect(queue.map((t) => t.message)).toEqual(['m2', 'm3', 'm4']);
    expect(queue).toHaveLength(MAX_TOASTS);
    queue = pushToast(queue, { id: '5', message: 'm3', type: 'error' });
    expect(queue.map((t) => t.message)).toEqual(['m2', 'm4', 'm3']);
  });
  it('sucesso tem tempo mínimo e cresce com o texto, com teto', () => {
    expect(toastDuration('success', 'Salvo.')).toBe(4_000);
    expect(toastDuration('info', 'x'.repeat(100))).toBe(6_000);
    expect(toastDuration('info', 'x'.repeat(2_000))).toBe(20_000);
  });
  it('aviso fica mais que o sucesso do mesmo tamanho', () => {
    const text = 'x'.repeat(100);
    expect(toastDuration('warning', text)!).toBeGreaterThan(toastDuration('success', text)!);
  });
});

describe('sinal de rascunho do totem (S2)', () => {
  it('liga e desliga', () => {
    expect(hasIdleDraft()).toBe(false);
    setIdleDraft(true);
    expect(hasIdleDraft()).toBe(true);
    setIdleDraft(false);
    expect(hasIdleDraft()).toBe(false);
  });
  it('contagem regressiva arredonda para cima e não fica negativa', () => {
    expect(warnSecondsLeft(0, 0, 15_000)).toBe(15);
    expect(warnSecondsLeft(0, 100, 15_000)).toBe(15);
    expect(warnSecondsLeft(0, 14_100, 15_000)).toBe(1);
    expect(warnSecondsLeft(0, 20_000, 15_000)).toBe(0);
  });
});

describe('flowMs e o aviso "Ainda está aí?"', () => {
  it('não envia o tempo da etiqueta em que o aviso apareceu', () => {
    resetIdleWarned();
    expect(flowMsUnlessWarned(12_000)).toBe(12_000);
    markIdleWarned();
    expect(flowMsUnlessWarned(12_000)).toBeUndefined();
    resetIdleWarned();
    expect(flowMsUnlessWarned(12_000)).toBe(12_000);
  });
  it('rascunho de várias origens: só some quando todas somem', () => {
    setIdleDraft(true, 'page');
    setIdleDraft(true, 'keyboard');
    setIdleDraft(false, 'keyboard');
    expect(hasIdleDraft()).toBe(true);
    setIdleDraft(false, 'page');
    expect(hasIdleDraft()).toBe(false);
  });
});

describe('storageOptions (S1)', () => {
  it('mostra os 3; os sem prazo no produto vão por último', () => {
    const list = storageOptions({ daysValidRefrigerated: 0, daysValidFrozen: 90, daysValidAmbient: 0 });
    expect(list.map((o) => o.type)).toEqual(['CONGELADO', 'REFRIGERADO', 'AMBIENTE']);
    expect(list.map((o) => o.hasDays)).toEqual([true, false, false]);
  });
  it('produto só com prazo em ambiente e produto sem prazo nenhum', () => {
    expect(storageOptions({ daysValidRefrigerated: 3, daysValidFrozen: 30, daysValidAmbient: undefined as unknown as number }).map((o) => o.type))
      .toEqual(['REFRIGERADO', 'CONGELADO', 'AMBIENTE']);
    expect(storageOptions({ daysValidRefrigerated: 0, daysValidFrozen: 0, daysValidAmbient: 0 }).every((o) => !o.hasDays)).toBe(true);
  });
});

describe('pinErrorText (C15)', () => {
  it('só acrescenta o aviso no PIN incorreto', () => {
    expect(pinErrorText('PIN incorreto.', 'INVALID_PIN')).toBe(`PIN incorreto. ${PIN_LOCK_HINT}`);
    expect(pinErrorText('Muitas tentativas de PIN.', 'RATE_LIMITED')).toBe('Muitas tentativas de PIN.');
  });
});
