// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConfirmOperator } from './useConfirmOperator';
import { useTotemStore } from '@/store/totemStore';
import { getOperator, markOperatorNeedsConfirm, rememberOperator } from '@/utils/totem';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Guard = ReturnType<typeof useConfirmOperator>['guard'];
let guard: Guard;
let paused: number[] = [];
let switched = 0;
let container: HTMLDivElement;
let root: Root;

function Harness() {
  const result = useConfirmOperator('Sub.', { onPaused: (ms) => paused.push(ms), onSwitch: () => { switched++; } });
  guard = result.guard;
  return <>{result.sheet}</>;
}

function button(text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
  if (!found) throw new Error(`botão não encontrado: ${text}`);
  return found as HTMLButtonElement;
}

function operatorOn(needsConfirm: boolean) {
  localStorage.clear();
  rememberOperator('Joana Lima');
  if (needsConfirm) markOperatorNeedsConfirm();
  act(() => useTotemStore.getState().syncOperator());
}

beforeEach(() => {
  paused = [];
  switched = 0;
  localStorage.clear();
  useTotemStore.setState({ operator: '', handlerToken: '', needsConfirm: false, operatorSheetOpen: false });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Harness />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('useConfirmOperator', () => {
  it('sem pergunta pendente a ação roda direto e o resultado volta', async () => {
    operatorOn(false);
    const action = vi.fn(() => 'ok');
    let result: unknown;
    await act(async () => { result = await guard(action); });
    expect(action).toHaveBeenCalledTimes(1);
    expect(result).toBe('ok');
    expect(container.querySelector('[data-confirm-operator]')).toBeNull();
  });

  it('com pergunta, a Promise só resolve no "Sim", que executa uma vez e devolve o resultado', async () => {
    operatorOn(true);
    const action = vi.fn(async () => 'erro do envio');
    let settled = false;
    let result: unknown;
    act(() => { void guard(action).then((value) => { settled = true; result = value; }); });
    expect(container.textContent).toContain('Você é Joana Lima?');
    expect(action).not.toHaveBeenCalled();
    expect(settled).toBe(false);

    await act(async () => { button('Sim, sou Joana').click(); });
    expect(action).toHaveBeenCalledTimes(1);
    expect(settled).toBe(true);
    expect(result).toBe('erro do envio');
    expect(useTotemStore.getState().needsConfirm).toBe(false);
    expect(getOperator()).toBe('Joana Lima'); // o "Sim" não apaga o operador
    expect(paused).toHaveLength(1);
    expect(container.querySelector('[data-confirm-operator]')).toBeNull();
  });

  it('"Trocar responsável" não executa, resolve undefined e abre a folha do responsável', async () => {
    operatorOn(true);
    const action = vi.fn(() => 1);
    let result: unknown = 'pendente';
    act(() => { void guard(action).then((value) => { result = value; }); });
    await act(async () => { button('Trocar responsável').click(); });
    expect(action).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
    expect(switched).toBe(1);
    expect(useTotemStore.getState().operatorSheetOpen).toBe(true);
    expect(container.querySelector('[data-confirm-operator]')).toBeNull();
  });

  it('Cancelar não executa e resolve undefined', async () => {
    operatorOn(true);
    const action = vi.fn(() => 1);
    let result: unknown = 'pendente';
    act(() => { void guard(action).then((value) => { result = value; }); });
    await act(async () => { button('Cancelar').click(); });
    expect(action).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
    expect(useTotemStore.getState().needsConfirm).toBe(true); // continua perguntando
  });

  it('operador que some com a pergunta aberta fecha a folha sem executar', async () => {
    operatorOn(true);
    const action = vi.fn(() => 1);
    let result: unknown = 'pendente';
    act(() => { void guard(action).then((value) => { result = value; }); });
    await act(async () => { useTotemStore.getState().invalidateOperator(); });
    expect(action).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
    expect(container.querySelector('[data-confirm-operator]')).toBeNull();
  });
});
