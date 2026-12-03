import { useId, useState } from 'react';
import { authApi } from '@/services';
import { extractError } from '@/services/api';
import { Spinner } from '@/components/ui/Spinner';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useToastContext } from '@/components/ui/Toast';
import { Modal } from '@/components/ui/Modal';

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useToastContext();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmation) { setError('A confirmação não confere com a nova senha.'); return; }
    setSaving(true);
    setError('');
    try {
      await authApi.changePassword(currentPassword, newPassword);
      toast('Senha alterada. Os outros aparelhos com esta conta foram desconectados.', 'success');
      onClose();
    } catch (err) {
      setError(extractError(err));
      setSaving(false);
    }
  }

  const ids = { current: useId(), next: useId(), confirm: useId() };
  const field = 'block text-xs font-bold uppercase tracking-wider text-slate-500';

  return (
    <Modal title="Trocar minha senha" onClose={onClose} busy={saving} widthClass="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>
        )}

        <div>
          <label htmlFor={ids.current} className={field}>Senha atual</label>
          <PasswordInput id={ids.current} required maxLength={72} autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="input mt-1.5" />
        </div>
        <div>
          <label htmlFor={ids.next} className={field}>Nova senha (mínimo 12 caracteres)</label>
          <PasswordInput id={ids.next} required minLength={12} maxLength={72} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="input mt-1.5" />
        </div>
        <div>
          <label htmlFor={ids.confirm} className={field}>Confirme a nova senha</label>
          <PasswordInput id={ids.confirm} required minLength={12} maxLength={72} autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className="input mt-1.5" />
        </div>

        <p className="text-xs text-slate-500">Este aparelho continua conectado; os outros precisarão entrar de novo.</p>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={saving} className="btn btn-ghost">Cancelar</button>
          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? <Spinner size="sm" className="text-white" /> : 'Salvar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
