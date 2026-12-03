import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { dismissRejected, loadRejected, withQueueLock, type RejectedRecord } from '@/utils/contingencyQueue';
import { formatDateTimeBR } from '@/utils/date';
import { STORAGE_LABEL } from '@/utils/totem';

/** Registros que o servidor recusou (menu do administrador): o gerente confere e só ele apaga, depois de lançar no painel. */
export function RejectedSheet({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<RejectedRecord[]>(() => loadRejected());
  const [confirming, setConfirming] = useState<string | null>(null);

  async function remove(requestId: string) {
    await withQueueLock(() => dismissRejected(requestId));
    setItems(loadRejected());
    setConfirming(null);
    onChanged();
  }

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/55 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Registros não aceitos">
      <div className="flex max-h-full w-full max-w-2xl flex-col rounded-3xl bg-white p-4 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-extrabold">Registros não aceitos</h2>
            <p className="mt-1 text-base text-slate-600">O sistema recusou estes registros. Lance no painel, em Registros de contingência, e depois marque aqui.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-12 w-12 shrink-0 touch-manipulation items-center justify-center rounded-xl bg-slate-100 active:bg-slate-200">
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto">
          {items.length === 0 && <p className="rounded-2xl bg-slate-50 p-4 text-lg font-bold text-slate-600">Nenhum registro não aceito.</p>}
          {items.map((item) => (
            <div key={item.requestId} className="rounded-2xl border border-rose-200 bg-rose-50 p-3">
              <p className="text-lg font-extrabold">{item.productName}</p>
              <p className="text-base text-slate-700">
                {STORAGE_LABEL[item.storageType]} · aberto em {formatDateTimeBR(item.openedAt)} · código {item.paperRef} · {item.responsibleName}
              </p>
              <p className="mt-1 flex items-start gap-2 text-base font-bold text-rose-800">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{item.reason}</span>
              </p>
              {confirming === item.requestId ? (
                <div className="mt-3 flex gap-2">
                  <button type="button" className="btn btn-outline h-14 flex-1 text-base" onClick={() => setConfirming(null)}>Voltar</button>
                  <button type="button" className="btn btn-danger h-14 flex-[2] text-base font-extrabold" onClick={() => void remove(item.requestId)}>Já lancei: remover da lista</button>
                </div>
              ) : (
                <button type="button" className="btn btn-outline mt-3 h-14 w-full text-base font-bold" onClick={() => setConfirming(item.requestId)}>Já lancei no painel</button>
              )}
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-ghost mt-3 h-14 text-lg" onClick={onClose}>Voltar ao totem</button>
      </div>
    </div>
  );
}
