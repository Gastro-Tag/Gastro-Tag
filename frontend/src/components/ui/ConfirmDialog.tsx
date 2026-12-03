import { ReactNode, useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/utils/cn';

interface ConfirmDialogProps {
  open:      boolean;
  title:     string;
  body:      ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel:  () => void;
  danger?:   boolean;
  /** Enquanto true (enviando), os botões, o X e o Esc ficam desativados: evita confirmar duas vezes. */
  busy?:     boolean;
}

/** Confirmação sobre o `Modal` (foco preso, Esc fecha, foco volta ao gatilho). Ação perigosa: o foco começa em "Cancelar". */
export function ConfirmDialog({
  open, title, body, confirmLabel = 'Confirmar',
  onConfirm, onCancel, danger = false, busy = false,
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Ação comum: o foco inicial vai para confirmar (o Modal foca o primeiro botão, "Cancelar", que fica antes no DOM).
  useEffect(() => {
    if (open && !danger) confirmRef.current?.focus();
  }, [open, danger]);

  if (!open) return null;

  const cancel = (
    <button key="cancel" type="button" disabled={busy} className="btn btn-outline w-full text-xs sm:w-auto" onClick={onCancel}>
      Cancelar
    </button>
  );
  const confirm = (
    <button
      key="confirm" ref={confirmRef} type="button" disabled={busy} onClick={onConfirm}
      className={cn(danger ? 'btn btn-danger' : 'btn btn-primary', 'w-full text-xs sm:w-auto')}
    >
      {confirmLabel}
    </button>
  );

  return (
    <Modal title={title} onClose={onCancel} busy={busy} widthClass="max-w-md">
      <div className="flex items-start gap-4">
        {danger && (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
        )}
        <div className="min-w-0 flex-1 text-xs leading-relaxed text-slate-500">{body}</div>
      </div>
      {/* DOM na ordem visual (Cancelar, Confirmar); no celular a coluna é invertida para o confirmar ficar em cima. */}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {cancel}
        {confirm}
      </div>
    </Modal>
  );
}
