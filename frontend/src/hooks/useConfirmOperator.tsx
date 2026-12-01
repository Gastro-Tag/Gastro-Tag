import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ConfirmOperatorSheet } from '@/components/totem/ConfirmOperatorSheet';
import { useTotemStore } from '@/store/totemStore';
import { getOperatorNeedsConfirm, runGuarded } from '@/utils/totem';

interface Options {
  /** Chamado ao escolher "Trocar responsável", antes de abrir a folha do responsável (ex.: fechar um diálogo por baixo). */
  onSwitch?: () => void;
  /** Quanto tempo (ms) a pergunta ficou aberta, ao ser respondida ou cancelada; serve para descontar da medição do fluxo. */
  onPaused?: (ms: number) => void;
}

interface Pending {
  run: () => unknown;
  resolve: (value: unknown) => void;
  askedAt: number;
}

/**
 * Pergunta "Você é X?" antes de uma ação que grava em nome do responsável salvo, quando o totem
 * ficou parado (ver `getOperatorNeedsConfirm`).
 *
 * `guard(action)` devolve uma Promise:
 * - sem pergunta pendente, executa a ação na hora e resolve com o resultado (mesmo número de toques de antes);
 * - com pergunta, resolve só no "Sim" (com o resultado da ação, que continua sem novo toque);
 * - "Trocar responsável" e Cancelar/Esc/sem operador resolvem com undefined e NÃO executam a ação.
 * Quem aguarda a Promise (ex.: o teclado, que fica ocupado) vê o resultado da ação depois do "Sim".
 *
 * Renderize `sheet` uma vez na tela.
 */
export function useConfirmOperator(subtitle = 'O nome sai na etiqueta e no registro.', options: Options = {}) {
  const operator = useTotemStore((state) => state.operator);
  const handlerToken = useTotemStore((state) => state.handlerToken);
  const { confirmOperator, openOperatorSheet, syncOperator } = useTotemStore();
  const [asking, setAsking] = useState(false);
  const pending = useRef<Pending | null>(null);
  const opts = useRef(options);
  opts.current = options;

  /** Encerra a pergunta; `run` = executa a ação e resolve com o resultado, senão resolve com undefined. */
  const settle = useCallback((run: boolean) => {
    const current = pending.current;
    pending.current = null;
    setAsking(false);
    if (!current) return;
    opts.current.onPaused?.(Math.max(0, performance.now() - current.askedAt));
    if (!run) { current.resolve(undefined); return; }
    try { current.resolve(current.run()); } catch (err) { current.resolve(Promise.reject(err)); }
  }, []);

  const guard = useCallback(<T,>(action: () => T): Promise<Awaited<T> | undefined> => {
    // Lê de novo no toque: o turno pode ter expirado desde a última sincronização.
    syncOperator();
    return new Promise((resolve) => {
      runGuarded(getOperatorNeedsConfirm(), () => resolve(action() as Awaited<T>), () => {
        if (pending.current) settle(false); // pergunta anterior fica sem resposta
        pending.current = { run: action, resolve: resolve as (value: unknown) => void, askedAt: performance.now() };
        setAsking(true);
      });
    });
  }, [syncOperator, settle]);

  // Sem responsável (turno expirou, operador limpo): a pergunta perde o sentido e a ação não roda.
  useEffect(() => {
    if (asking && !operator) settle(false);
  }, [asking, operator, settle]);

  // Saiu da tela com a pergunta aberta: quem aguardava a Promise é liberado, sem executar.
  useEffect(() => () => {
    const current = pending.current;
    pending.current = null;
    current?.resolve(undefined);
  }, []);

  const sheet: ReactNode = asking && operator ? (
    <ConfirmOperatorSheet
      name={operator}
      verified={Boolean(handlerToken)}
      subtitle={subtitle}
      onYes={() => { confirmOperator(); settle(true); }}
      onSwitch={() => { settle(false); opts.current.onSwitch?.(); openOperatorSheet(); }}
      onCancel={() => settle(false)}
    />
  ) : null;

  return { guard, sheet };
}
