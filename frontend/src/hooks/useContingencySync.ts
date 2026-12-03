import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { contingencyApi, normalizeCatalogItem } from '@/services';
import { extractError } from '@/services/api';
import {
  CATALOG_REFRESH_MS, counts, saveCatalog, sendQueue, withSendLock, type SendResult,
} from '@/utils/contingencyQueue';

// Um envio por vez em todo o aparelho (dois ouvintes ou dois toques nunca mandam em paralelo)
// (e, com `navigator.locks`, em todas as abas: as outras pulam.)
async function flushQueue(): Promise<SendResult | null> {
  if (counts().pending === 0) return null;
  const outcome = await withSendLock(() => sendQueue(
    async (dto) => { await contingencyApi.sync(dto); },
    (err) => ({
      status: axios.isAxiosError(err) ? err.response?.status : undefined,
      message: extractError(err),
    }),
  ));
  return outcome.ran ? outcome.value : null;
}

/**
 * Contingência no tablet: guarda a cópia do catálogo e envia a fila quando o servidor está no ar.
 * `trigger` deve ser chamado quando a rede volta (`recovered` do useOutageTracker); também roda ao abrir o totem.
 * Nunca lança e nunca bloqueia a etiqueta normal.
 */
export function useContingencySync(): {
  pending: number; rejected: number; sentNotice: number | null; dismissSent: () => void; trigger: () => void; refreshCounts: () => void;
} {
  const [state, setState] = useState(() => counts());
  const [sentNotice, setSentNotice] = useState<number | null>(null);

  const refreshCounts = useCallback(() => {
    const next = counts();
    setState((current) => (current.pending === next.pending && current.rejected === next.rejected ? current : next));
  }, []);

  const trigger = useCallback(() => {
    void flushQueue().then((result) => {
      if (result && result.sent > 0) setSentNotice((current) => (current ?? 0) + result.sent);
    }).catch(() => { /* falha de envio fica para a próxima vez */ }).finally(refreshCounts);
  }, [refreshCounts]);

  // Ao abrir o totem: envia o que sobrou e copia o catálogo; depois renova a cada 10 min.
  useEffect(() => {
    let active = true;
    const loadCatalog = async () => {
      try {
        const { data } = await contingencyApi.catalog();
        if (active && Array.isArray(data.data)) {
          saveCatalog(data.data.map(normalizeCatalogItem), Date.now(), undefined, { generatedAt: data.meta?.generatedAt, today: data.meta?.today });
        }
      } catch { /* sem rede ou sem a rota: a cópia anterior continua valendo */ }
    };
    trigger();
    void loadCatalog();
    const id = window.setInterval(() => { void loadCatalog(); trigger(); }, CATALOG_REFRESH_MS);
    // Outra aba/tela (fluxo "sem sistema") gravou na fila: o contador acompanha.
    const onQueue = () => refreshCounts();
    window.addEventListener('totem:queue', onQueue);
    return () => { active = false; window.clearInterval(id); window.removeEventListener('totem:queue', onQueue); };
  }, [trigger, refreshCounts]);

  const dismissSent = useCallback(() => setSentNotice(null), []);
  return { pending: state.pending, rejected: state.rejected, sentNotice, dismissSent, trigger, refreshCounts };
}
