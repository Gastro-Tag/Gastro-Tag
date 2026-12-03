// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: { busy?: boolean; danger?: boolean; onConfirm?: () => void; onCancel?: () => void }) {
  act(() => {
    root.render(
      <ConfirmDialog
        open title="Desativar produto" body="Texto" confirmLabel="Desativar"
        danger={props.danger} busy={props.busy}
        onConfirm={props.onConfirm ?? (() => {})} onCancel={props.onCancel ?? (() => {})}
      />,
    );
  });
}

const buttons = () => Array.from(document.querySelectorAll('button')).filter((b) => b.textContent === 'Desativar' || b.textContent === 'Cancelar');

describe('ConfirmDialog', () => {
  it('é um diálogo modal com título', () => {
    render({});
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.textContent).toContain('Desativar produto');
  });

  it('Esc cancela quando não está ocupado', () => {
    const onCancel = vi.fn();
    render({ onCancel });
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('ocupado: botões desativados e Esc não cancela (sem segundo envio)', () => {
    const onCancel = vi.fn();
    render({ busy: true, onCancel });
    expect(buttons().every((b) => b.disabled)).toBe(true);
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('ação perigosa começa com o foco em Cancelar', () => {
    render({ danger: true });
    expect(document.activeElement?.textContent).toBe('Cancelar');
  });

  it('ação comum começa com o foco em confirmar', () => {
    render({});
    expect(document.activeElement?.textContent).toBe('Desativar');
  });
});
