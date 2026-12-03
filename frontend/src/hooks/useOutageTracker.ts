import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { contingencyApi } from '@/services';
import { subscribeApiActivity } from '@/services/api';
import { NO_FAILURES, msUntilBanner, registerFailure, shouldShowBanner, type OfflineBannerState } from '@/utils/offlineBanner';
import { clearPending, loadPendingOutage, markOffline, savePending, takeOutage } from '@/utils/outage';

/** Toque até 60 s antes da falha conta como uso do totem durante a queda. */
const RECENT_USE_MS = 60_000;

/**
 * Contingência no totem: mede a queda de rede e avisa o gerente pelo servidor.
 * Só observa: nunca bloqueia nem altera nenhuma chamada, e qualquer falha aqui é silenciosa.
 * Devolve a duração a mostrar no aviso (ms), a função que o dispensa e `offline` (há queda em andamento: só reflete
 * o mesmo estado de `markOffline`/`takeOutage`, para a faixa fixa do totem).
 */
export function useOutageTracker(onRecovered?: () => void): { noticeMs: number | null; dismiss: () => void; offline: boolean } {
  const [noticeMs, setNoticeMs] = useState<number | null>(null);
  // Faixa "Sem rede": só depois de 2 falhas seguidas ou ~15 s; some na primeira resposta OK. Estado próprio da faixa.
  const [bannerState, setBannerState] = useState<OfflineBannerState>(NO_FAILURES);
  const [clockNow, setClockNow] = useState(() => Date.now());
  // Quem quiser agir quando a rede volta (ex.: enviar a fila de registros) passa o ouvinte; sempre o mais recente.
  const onRecoveredRef = useRef(onRecovered);
  onRecoveredRef.current = onRecovered;
  useEffect(() => {
    const wait = msUntilBanner(bannerState, Date.now());
    if (wait === null) return;
    const timer = window.setTimeout(() => setClockNow(Date.now()), wait + 50);
    return () => window.clearTimeout(timer);
  }, [bannerState]);
  const offline = shouldShowBanner(bannerState, clockNow);

  useEffect(() => {
    // Envio em andamento: quem chega durante ele espera o mesmo, para a fila de registros nunca passar na frente.
    let inflight: Promise<void> | null = null;
    let lastInteraction = 0;
    const onInteraction = () => { lastInteraction = Date.now(); };
    const usedRecently = () => Date.now() - lastInteraction <= RECENT_USE_MS;

    function send(): Promise<void> {
      if (!inflight) inflight = sendNow().finally(() => { inflight = null; });
      return inflight;
    }

    async function sendNow() {
      const pending = loadPendingOutage(Date.now());
      if (pending === null) return;
      try {
        await contingencyApi.reportOutage(pending.durationMs, pending.endedAgoMs);
        clearPending();
      } catch (err) {
        // Rede, 5xx, 401 (a renovação da sessão cuida) e 429 tentam de novo na próxima resposta de sucesso;
        // outro 4xx não vai mudar e descartar evita repetir para sempre.
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        if (status && status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) clearPending();
      }
    }

    function recovered() {
      setBannerState(NO_FAILURES);
      const now = Date.now();
      const durationMs = takeOutage(now);
      if (durationMs !== null) {
        savePending(durationMs, now); // fica guardada até o POST dar certo
        setNoticeMs(durationMs);
      }
      // O aviso de queda sobe ANTES da fila de registros: o servidor liga cada registro à queda que cobre a abertura.
      void send().then(() => { try { onRecoveredRef.current?.(); } catch { /* o ouvinte nunca afeta a medição */ } });
    }

    const onOffline = () => { markOffline(Date.now(), usedRecently()); setBannerState((state) => registerFailure(state, Date.now())); };
    window.addEventListener('offline', onOffline);
    window.addEventListener('pointerdown', onInteraction, { capture: true, passive: true });
    window.addEventListener('keydown', onInteraction, { capture: true, passive: true });
    window.addEventListener('online', recovered);
    const unsubscribe = subscribeApiActivity((activity) => {
      if (activity === 'network-error') { markOffline(Date.now(), usedRecently()); setBannerState((state) => registerFailure(state, Date.now())); }
      else recovered();
    });
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', recovered);
      window.removeEventListener('pointerdown', onInteraction, { capture: true });
      window.removeEventListener('keydown', onInteraction, { capture: true });
      unsubscribe();
    };
  }, []);

  const dismiss = useCallback(() => setNoticeMs(null), []);
  return { noticeMs, dismiss, offline };
}
