import { useEffect, useState } from 'react';
import { labelApi } from '@/services';
import { extractError, extractErrorCode, isNetworkFailure } from '@/services/api';
import type { SplitPreview, StorageType } from '@/types';
import { hasTemperature } from '@/utils/temperature';

export type SplitPreviewState =
  | { status: 'loading' }
  | { status: 'ok'; data: SplitPreview }
  | { status: 'error'; message: string; code?: string; network?: boolean };

/** Prévia da data da filha. A data e o teto pela origem vêm sempre do servidor. */
export function useSplitPreview(parentId: string | null, storageType: StorageType, temperature: number | null): SplitPreviewState {
  const [state, setState] = useState<SplitPreviewState>({ status: 'loading' });

  useEffect(() => {
    if (!parentId) return;
    let active = true;
    setState({ status: 'loading' });
    // Ambiente nunca envia temperatura (o servidor responde 422).
    const sent = hasTemperature(storageType) ? temperature ?? undefined : undefined;
    labelApi.splitPreview(parentId, { storageType, storageTemperature: sent })
      .then(({ data }) => { if (active) setState({ status: 'ok', data: data.data }); })
      .catch((error) => { if (active) setState({ status: 'error', message: extractError(error), code: extractErrorCode(error), network: isNetworkFailure(error) }); });
    return () => { active = false; };
  }, [parentId, storageType, hasTemperature(storageType) ? temperature : null]); // eslint-disable-line react-hooks/exhaustive-deps

  return state;
}
