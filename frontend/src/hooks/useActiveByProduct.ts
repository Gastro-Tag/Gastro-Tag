import { useEffect, useState } from 'react';
import { labelApi } from '@/services';
import type { StorageType } from '@/types';
import type { ActiveLabelSummary } from '@/utils/fefo';

export interface ActiveByProduct {
  items: ActiveLabelSummary[];
  /** Total do servidor, só do armazenamento pedido. */
  total: number;
}

/**
 * Etiquetas ATIVAS do produto (e do armazenamento), só para o aviso FEFO. Nunca atrapalha: enquanto carrega e se o GET
 * falhar, devolve null (nada aparece) e nenhum erro vai para a tela. Sem `productId`, nem consulta.
 */
export function useActiveByProduct(productId: string | null | undefined, storageType?: StorageType | null): ActiveByProduct | null {
  const key = productId ? `${productId}|${storageType ?? ''}` : '';
  const [state, setState] = useState<{ key: string; data: ActiveByProduct } | null>(null);

  useEffect(() => {
    setState(null); // nunca mostra dado de outro produto ou armazenamento
    if (!productId) return;
    let active = true;
    labelApi.activeByProduct(productId, storageType ?? undefined)
      .then(({ data }) => {
        if (!active) return;
        const items = Array.isArray(data.data) ? data.data : [];
        setState({ key, data: { items, total: data.meta?.total ?? items.length } });
      })
      .catch(() => { if (active) setState(null); });
    return () => { active = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return key && state?.key === key ? state.data : null;
}
