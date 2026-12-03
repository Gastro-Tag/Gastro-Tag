import { useEffect } from 'react';
import { resetIdleWarned, setIdleDraft } from '@/utils/idleDraft';

/** Avisa o totem que esta tela tem dados preenchidos que a volta ao início apagaria. */
export function useIdleDraft(filled: boolean): void {
  // Tela nova = fluxo novo: o aviso de uma etiqueta anterior não conta.
  useEffect(() => { resetIdleWarned(); }, []);
  useEffect(() => {
    setIdleDraft(filled);
    return () => setIdleDraft(false);
  }, [filled]);
}
