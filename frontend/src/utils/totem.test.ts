import { beforeEach, describe, expect, it } from 'vitest';
import {
  cleanName, clearOperator, getHandlerToken, getOperatorSession, rememberVerifiedOperator, dateDraft, formatDateDraft, getOperator, getRecentOperators,
  clearOperatorNeedsConfirm, firstName, getOperatorNeedsConfirm, markOperatorNeedsConfirm, runGuarded,
  normalizeText, parseDateDraft, rememberOperator, storagesOf, printStep, getLastStorage, rememberChoices, STORAGE_LABEL,
} from './totem';

const HOUR = 60 * 60 * 1000;

beforeEach(() => localStorage.clear());

describe('cleanName', () => {
  it('colapsa espaços e apara as pontas', () => {
    expect(cleanName('  Maria   da  Silva ')).toBe('Maria da Silva');
  });
  it('limita a 100 caracteres', () => {
    expect(cleanName('a'.repeat(150))).toHaveLength(100);
  });
});

describe('normalizeText', () => {
  it('remove acentos, minúsculas e apara', () => {
    expect(normalizeText('  FRANGO Açaí Pão ')).toBe('frango acai pao');
  });
});

describe('operador do turno', () => {
  it('vazio quando nada foi salvo', () => {
    expect(getOperator()).toBe('');
  });
  it('mantém o operador dentro de 10 h', () => {
    rememberOperator('Ana', 1_000);
    expect(getOperator(1_000 + 10 * HOUR)).toBe('Ana');
  });
  it('expira após 10 h', () => {
    rememberOperator('Ana', 1_000);
    expect(getOperator(1_000 + 10 * HOUR + 1)).toBe('');
  });
  it('ignora nome vazio', () => {
    rememberOperator('   ', 1_000);
    expect(getOperator(1_000)).toBe('');
    expect(getRecentOperators()).toEqual([]);
  });
  it('tolera JSON corrompido no localStorage', () => {
    localStorage.setItem('gastrotag:totem:operator', '{quebrado');
    expect(getOperator()).toBe('');
  });
});

describe('operadores recentes', () => {
  it('põe o mais novo na frente e remove duplicata sem diferenciar caixa', () => {
    rememberOperator('Ana');
    rememberOperator('Bia');
    rememberOperator('ana');
    expect(getRecentOperators()).toEqual(['ana', 'Bia']);
  });
  it('guarda no máximo 8', () => {
    for (let i = 1; i <= 10; i++) rememberOperator(`Op${i}`);
    const list = getRecentOperators();
    expect(list).toHaveLength(8);
    expect(list[0]).toBe('Op10');
  });
});

describe('datas digitadas', () => {
  it('formatDateDraft formata parcial e completo', () => {
    expect(formatDateDraft('25')).toBe('25');
    expect(formatDateDraft('2512')).toBe('25/12');
    expect(formatDateDraft('25122026')).toBe('25/12/2026');
    expect(formatDateDraft('')).toBe('');
  });
  it('parseDateDraft aceita ano de 4 e 2 dígitos', () => {
    expect(parseDateDraft('25122026')).toBe('2026-12-25');
    expect(parseDateDraft('251226')).toBe('2026-12-25');
  });
  it('parseDateDraft rejeita datas inexistentes e formatos inválidos', () => {
    expect(parseDateDraft('31022026')).toBeNull();
    expect(parseDateDraft('00012026')).toBeNull();
    expect(parseDateDraft('2512')).toBeNull();
    expect(parseDateDraft('abcdefgh')).toBeNull();
  });
  it('parseDateDraft aceita 29/02 em ano bissexto apenas', () => {
    expect(parseDateDraft('29022028')).toBe('2028-02-29');
    expect(parseDateDraft('29022027')).toBeNull();
  });
  it('dateDraft inverte ISO para ddmmaaaa', () => {
    expect(dateDraft('2026-12-25')).toBe('25122026');
    expect(parseDateDraft(dateDraft('2026-01-05'))).toBe('2026-01-05');
  });
});

describe('operador com PIN', () => {
  const op = { id: 'u1', name: ' Carla  Dias ' };
  const T0 = 1_000_000;

  it('guarda sessão com id, nome limpo e token', () => {
    rememberVerifiedOperator(op, 'tok', new Date(T0 + 5 * HOUR).toISOString(), T0);
    expect(getOperatorSession(T0)).toMatchObject({ id: 'u1', name: 'Carla Dias', handlerToken: 'tok' });
    expect(getHandlerToken(T0)).toBe('tok');
    expect(getOperator(T0)).toBe('Carla Dias');
  });
  it('expira no menor entre 10 h e expiresAt (expiresAt antes)', () => {
    rememberVerifiedOperator(op, 'tok', new Date(T0 + 2 * HOUR).toISOString(), T0);
    expect(getHandlerToken(T0 + 2 * HOUR - 1)).toBe('tok');
    expect(getOperatorSession(T0 + 2 * HOUR)).toBeNull();
    expect(getHandlerToken(T0 + 2 * HOUR)).toBe('');
  });
  it('expira no menor entre 10 h e expiresAt (10 h antes)', () => {
    rememberVerifiedOperator(op, 'tok', new Date(T0 + 20 * HOUR).toISOString(), T0);
    expect(getOperatorSession(T0 + 10 * HOUR - 1)).not.toBeNull();
    expect(getOperatorSession(T0 + 10 * HOUR + 1)).toBeNull();
  });
  it('expiresAt inválido cai para 10 h', () => {
    rememberVerifiedOperator(op, 'tok', 'lixo', T0);
    expect(getOperatorSession(T0 + 10 * HOUR - 1)?.handlerToken).toBe('tok');
    expect(getOperatorSession(T0 + 10 * HOUR + 1)).toBeNull();
  });
  it('rememberOperator (nome digitado) apaga o token anterior', () => {
    rememberVerifiedOperator(op, 'tok', new Date(T0 + 5 * HOUR).toISOString(), T0);
    rememberOperator('Beto', T0);
    expect(getHandlerToken(T0)).toBe('');
    expect(getOperatorSession(T0)).toMatchObject({ name: 'Beto' });
    expect(getOperatorSession(T0)?.id).toBeUndefined();
  });
  it('clearOperator limpa o operador e o token', () => {
    rememberVerifiedOperator(op, 'tok', new Date(T0 + 5 * HOUR).toISOString(), T0);
    clearOperator();
    expect(getOperatorSession(T0)).toBeNull();
    expect(getOperator(T0)).toBe('');
    expect(getHandlerToken(T0)).toBe('');
  });
});

describe('storagesOf (armazenamentos do produto)', () => {
  const none = { daysValidRefrigerated: 0, daysValidFrozen: 0, daysValidAmbient: 0 };
  it('só Ambiente quando só ele tem prazo', () => {
    expect(storagesOf({ ...none, daysValidAmbient: 180 })).toEqual(['AMBIENTE']);
  });
  it('mantém a ordem Refrigerado, Congelado, Ambiente', () => {
    expect(storagesOf({ daysValidRefrigerated: 3, daysValidFrozen: 30, daysValidAmbient: 7 })).toEqual(['REFRIGERADO', 'CONGELADO', 'AMBIENTE']);
    expect(storagesOf({ ...none, daysValidRefrigerated: 3 })).toEqual(['REFRIGERADO']);
    expect(storagesOf({ ...none, daysValidFrozen: 30 })).toEqual(['CONGELADO']);
  });
  it('produto sem daysValidAmbient na resposta não quebra', () => {
    expect(storagesOf({ daysValidRefrigerated: 3, daysValidFrozen: 0 } as never)).toEqual(['REFRIGERADO']);
  });
  it('sem nenhum prazo, deixa o servidor decidir, só com os de temperatura', () => {
    expect(storagesOf(none)).toEqual(['REFRIGERADO', 'CONGELADO']);
  });
});

describe('printStep (pular a temperatura no Ambiente)', () => {
  it('Ambiente imprime direto, sem temperatura', () => {
    expect(printStep('AMBIENTE', undefined)).toBe('imprimir');
  });
  it('Refrigerado e Congelado pedem a temperatura até confirmar', () => {
    expect(printStep('REFRIGERADO', undefined)).toBe('temperatura');
    expect(printStep('CONGELADO', undefined)).toBe('temperatura');
    expect(printStep('REFRIGERADO', 4)).toBe('imprimir');
    expect(printStep('CONGELADO', 0)).toBe('imprimir');
  });
});

describe('último armazenamento por produto', () => {
  it('guarda e devolve AMBIENTE', () => {
    expect(getLastStorage('p1')).toBeNull();
    rememberChoices('p1', 'AMBIENTE');
    expect(getLastStorage('p1')).toBe('AMBIENTE');
    rememberChoices('p1', 'CONGELADO');
    expect(getLastStorage('p1')).toBe('CONGELADO');
  });
  it('STORAGE_LABEL tem Ambiente', () => {
    expect(STORAGE_LABEL.AMBIENTE).toBe('Ambiente');
  });
});

describe('confirmação do responsável', () => {
  beforeEach(() => localStorage.clear());

  it('sem operador salvo, nunca pergunta (idle ou carga não marcam nada)', () => {
    expect(markOperatorNeedsConfirm()).toBe(false);
    expect(getOperatorNeedsConfirm()).toBe(false);
  });
  it('com operador, começa sem perguntar e passa a perguntar depois do idle ou da carga', () => {
    rememberOperator('Joana Lima');
    expect(getOperatorNeedsConfirm()).toBe(false);
    expect(markOperatorNeedsConfirm()).toBe(true);
    expect(getOperatorNeedsConfirm()).toBe(true);
    expect(getOperator()).toBe('Joana Lima'); // não apaga o operador
  });
  it('"Sim" limpa a pergunta e mantém o operador', () => {
    rememberOperator('Joana');
    markOperatorNeedsConfirm();
    clearOperatorNeedsConfirm();
    expect(getOperatorNeedsConfirm()).toBe(false);
    expect(getOperator()).toBe('Joana');
  });
  it('trocar o responsável (nome ou PIN) limpa a pergunta', () => {
    rememberOperator('Joana');
    markOperatorNeedsConfirm();
    rememberOperator('Pedro');
    expect(getOperatorNeedsConfirm()).toBe(false);
    markOperatorNeedsConfirm();
    rememberVerifiedOperator({ id: 'u1', name: 'Maria' }, 'tok', new Date(Date.now() + HOUR).toISOString());
    expect(getOperatorNeedsConfirm()).toBe(false);
  });
  it('operador limpo ou expirado desliga a pergunta', () => {
    rememberOperator('Joana', 1_000);
    markOperatorNeedsConfirm(1_000);
    expect(getOperatorNeedsConfirm(1_000 + 9 * HOUR)).toBe(true);
    expect(getOperatorNeedsConfirm(1_000 + 11 * HOUR)).toBe(false); // turno de 10 h expirou
    clearOperator();
    expect(getOperatorNeedsConfirm(1_000)).toBe(false);
  });
  it('token do PIN vencido desliga a pergunta', () => {
    const now = 5_000;
    rememberVerifiedOperator({ id: 'u1', name: 'Maria' }, 'tok', new Date(now + HOUR).toISOString(), now);
    markOperatorNeedsConfirm(now);
    expect(getOperatorNeedsConfirm(now + 2 * HOUR)).toBe(false);
  });
  it('um novo turno depois de expirar não herda a pergunta antiga', () => {
    rememberOperator('Joana', 1_000);
    markOperatorNeedsConfirm(1_000);
    rememberOperator('Pedro', 1_000 + 12 * HOUR);
    expect(getOperatorNeedsConfirm(1_000 + 12 * HOUR)).toBe(false);
  });
  it('firstName pega o primeiro nome', () => {
    expect(firstName('  Maria   da Silva')).toBe('Maria');
    expect(firstName('Joana')).toBe('Joana');
  });
  it('runGuarded: executa direto sem pergunta, adia com pergunta', () => {
    let asked = 0;
    expect(runGuarded(false, () => 42, () => { asked++; })).toBe(42);
    expect(asked).toBe(0);
    let ran = 0;
    expect(runGuarded(true, () => { ran++; return 1; }, () => { asked++; })).toBeUndefined();
    expect(ran).toBe(0);
    expect(asked).toBe(1);
  });
});
