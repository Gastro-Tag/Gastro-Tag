import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Pencil, Plus, Power, RotateCcw, Thermometer } from 'lucide-react';
import { equipmentApi, settingsApi } from '@/services';
import { extractError } from '@/services/api';
import type {
  AppSettings, CorrectiveAction, Equipment, EquipmentReadingRow, EquipmentReadingsMeta, EquipmentToday, TemperatureStorageType,
} from '@/types';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { LoadError } from '@/components/ui/LoadError';
import { Modal } from '@/components/ui/Modal';
import { PageLoader, Spinner } from '@/components/ui/Spinner';
import { useToastContext } from '@/components/ui/Toast';
import { shiftDate, useKitchenInfo } from '@/hooks/useKitchenInfo';
import { formatDateTimeBR, kitchenDayOf } from '@/utils/date';
import {
  ACTION_PENDING_LABEL, CORRECTIVE_ACTIONS, CORRECTIVE_ACTION_LABEL, CORRECTIVE_NOTE_MAX, EQUIPMENT_STORAGE_LABEL, NO_READING_TODAY,
  correctiveActionLabel, equipmentRangeText, inactiveSectionTitle, isActionPending, isBeforeActionFeature, missingToday, normalizeCorrectiveNote, pendingTodayText,
  splitEquipment, validateEquipmentForm, withoutActionText,
} from '@/utils/equipment';
import { formatTemperatureShort } from '@/utils/temperature';
import { cn } from '@/utils/cn';

/** Temperaturas dos equipamentos (ADMIN): interruptor, cadastro, quadro de hoje e histórico. Não mexe na etiqueta. */
export function EquipmentPage() {
  const { toast } = useToastContext();
  const kitchen = useKitchenInfo();

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [settingsBusy, setSettingsBusy] = useState(false);

  const [equipment, setEquipment] = useState<Equipment[] | null>(null);
  const [equipmentError, setEquipmentError] = useState('');
  const [today, setToday] = useState<EquipmentToday[] | null>(null);
  const [todayError, setTodayError] = useState('');

  const [editing, setEditing] = useState<Equipment | 'new' | null>(null);
  const [deactivating, setDeactivating] = useState<Equipment | null>(null);
  const [deactivateBusy, setDeactivateBusy] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const { data } = await settingsApi.get();
      setSettings(data.data);
      setSettingsError('');
    } catch (err) {
      setSettingsError(extractError(err));
    }
  }, []);

  const loadEquipment = useCallback(async () => {
    try {
      const { data } = await equipmentApi.list(true);
      setEquipment(data.data);
      setEquipmentError('');
    } catch (err) {
      setEquipmentError(extractError(err));
    }
  }, []);

  const loadToday = useCallback(async () => {
    try {
      const { data } = await equipmentApi.today();
      setToday(data.data);
      setTodayError('');
    } catch (err) {
      setTodayError(extractError(err));
    }
  }, []);

  useEffect(() => { void loadSettings(); void loadEquipment(); void loadToday(); }, [loadSettings, loadEquipment, loadToday]);

  async function toggle() {
    if (!settings || settingsBusy) return;
    setSettingsBusy(true);
    try {
      const { data } = await settingsApi.update({ equipmentTemperatureEnabled: !settings.equipmentTemperatureEnabled });
      setSettings(data.data);
      toast(data.data.equipmentTemperatureEnabled ? 'Registro de temperatura ligado.' : 'Registro de temperatura desligado.', 'success');
      void loadToday();
    } catch (err) {
      toast(extractError(err), 'error');
      void loadSettings(); // a resposta pode ter se perdido: o interruptor volta a refletir o servidor
    } finally {
      setSettingsBusy(false);
    }
  }

  async function deactivate() {
    if (!deactivating || deactivateBusy) return;
    setDeactivateBusy(true);
    try {
      await equipmentApi.deactivate(deactivating.id);
      toast(`${deactivating.name} desativado. O histórico continua.`, 'success');
      setDeactivating(null);
      void loadEquipment();
      void loadToday();
    } catch (err) {
      toast(extractError(err), 'error');
    } finally {
      setDeactivateBusy(false);
    }
  }

  async function reactivate(item: Equipment) {
    if (reactivatingId) return;
    setReactivatingId(item.id);
    try {
      await equipmentApi.reactivate(item.id);
      toast(settings?.equipmentTemperatureEnabled ? `${item.name} reativado. Volta a aparecer no totem.` : `${item.name} reativado.`, 'success');
      void loadEquipment();
      void loadToday();
    } catch (err) {
      toast(extractError(err), 'error'); // 409 de nome em uso vem em pt-BR do servidor
    } finally {
      setReactivatingId(null);
    }
  }

  function saved(message: string) {
    toast(message, 'success');
    setEditing(null);
    void loadEquipment();
    void loadToday();
  }

  const enabled = settings?.equipmentTemperatureEnabled === true;
  const { active: activeEquipment, inactive: inactiveEquipment } = splitEquipment(equipment ?? []);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="lg:hidden">
        <h1 className="page-title">Temperaturas dos equipamentos</h1>
        <p className="page-subtitle">Leituras digitadas por geladeira e freezer</p>
      </div>

      <section className="card bg-white p-4 sm:p-5" aria-labelledby="temp-registro-titulo">
        {settings ? (
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 id="temp-registro-titulo" className="text-base font-bold text-charcoal-800">Registro de temperatura dos equipamentos</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {enabled
                  ? 'Ligado: o totem mostra o botão "Temperaturas" e o operador digita a temperatura medida de cada geladeira ou freezer. É um registro à parte, que não interfere na etiqueta.'
                  : 'Desligado: o totem não mostra o botão. Ligue para registrar a temperatura medida dos equipamentos; a etiqueta não muda.'}
              </p>
              <p className="mt-1 text-[11px] text-slate-600">A temperatura é a que o operador digita, não uma leitura de sensor. As faixas são as que a cozinha cadastra abaixo.</p>
            </div>
            <button
              type="button" role="switch" aria-checked={enabled} aria-labelledby="temp-registro-titulo"
              disabled={settingsBusy} onClick={() => void toggle()}
              className={cn(
                'relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-60',
                enabled ? 'bg-brand-500' : 'bg-slate-300',
              )}
            >
              <span className={cn('inline-block h-6 w-6 rounded-full bg-white shadow transition-transform', enabled ? 'translate-x-7' : 'translate-x-1')} />
              <span className="sr-only">{enabled ? 'Ligado' : 'Desligado'}</span>
            </button>
          </div>
        ) : settingsError ? (
          <LoadError title="Não foi possível carregar a configuração" message={settingsError} onRetry={() => void loadSettings()} />
        ) : (
          <div className="flex justify-center py-4"><Spinner /></div>
        )}
      </section>

      <TodayBoard items={today} error={todayError} onRetry={() => void loadToday()} />

      <section className="card bg-white p-4 sm:p-5" aria-labelledby="temp-equip-titulo">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="temp-equip-titulo" className="text-base font-bold text-charcoal-800">Equipamentos</h2>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Novo equipamento
          </button>
        </div>
        {equipmentError && !equipment ? (
          <div className="mt-3"><LoadError title="Não foi possível carregar os equipamentos" message={equipmentError} onRetry={() => void loadEquipment()} /></div>
        ) : !equipment ? (
          <PageLoader />
        ) : activeEquipment.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            {inactiveEquipment.length === 0
              ? 'Nenhum equipamento cadastrado. Cadastre cada geladeira ou freezer com a faixa de temperatura que a cozinha definiu.'
              : 'Nenhum equipamento ativo. Cadastre um novo ou reative um dos desativados abaixo.'}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {activeEquipment.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                <Thermometer className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className={cn('break-words text-sm font-bold', item.active ? 'text-charcoal-800' : 'text-slate-500')}>{item.name}</div>
                  <div className="text-xs text-slate-500">
                    {EQUIPMENT_STORAGE_LABEL[item.storageType]} · faixa {equipmentRangeText(item.minTemperature, item.maxTemperature)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn btn-outline btn-sm" aria-label={`Editar ${item.name}`} onClick={() => setEditing(item)}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Editar
                  </button>
                  <button type="button" className="btn btn-outline btn-sm" aria-label={`Desativar ${item.name}`} onClick={() => setDeactivating(item)}>
                    <Power className="h-3.5 w-3.5" aria-hidden="true" /> Desativar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {equipment && inactiveEquipment.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <button
              type="button" className="flex min-h-11 items-center gap-1.5 text-sm font-bold text-slate-700"
              aria-expanded={showInactive} aria-controls="temp-desativados" onClick={() => setShowInactive((v) => !v)}
            >
              {showInactive ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
              {inactiveSectionTitle(inactiveEquipment.length)}
            </button>
            {showInactive && (
              <ul id="temp-desativados" className="divide-y divide-slate-100">
                {inactiveEquipment.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Thermometer className="h-5 w-5 shrink-0 text-slate-300" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-bold text-slate-500">{item.name}</div>
                      <div className="text-xs text-slate-500">
                        {EQUIPMENT_STORAGE_LABEL[item.storageType]} · faixa {equipmentRangeText(item.minTemperature, item.maxTemperature)}
                      </div>
                    </div>
                    <button
                      type="button" className="btn btn-outline btn-sm" aria-label={`Reativar ${item.name}`}
                      disabled={reactivatingId !== null} onClick={() => void reactivate(item)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> {reactivatingId === item.id ? 'Reativando…' : 'Reativar'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <History equipment={equipment ?? []} kitchenToday={kitchen?.kitchenToday ?? null} onActionSaved={() => void loadToday()} />

      {editing && (
        <EquipmentFormModal
          item={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}

      <ConfirmDialog
        open={deactivating !== null}
        title="Desativar equipamento?"
        body={deactivating ? `${deactivating.name} deixa de aparecer no totem. As leituras já registradas continuam no histórico.` : ''}
        confirmLabel={deactivateBusy ? 'Desativando…' : 'Desativar'}
        danger
        onCancel={() => { if (!deactivateBusy) setDeactivating(null); }}
        onConfirm={() => void deactivate()}
      />
    </div>
  );
}

// ── Hoje ─────────────────────────────────────────────────
function TodayBoard({ items, error, onRetry }: { items: EquipmentToday[] | null; error: string; onRetry: () => void }) {
  return (
    <section className="card bg-white p-4 sm:p-5" aria-labelledby="temp-hoje-titulo">
      <h2 id="temp-hoje-titulo" className="text-base font-bold text-charcoal-800">Hoje</h2>
      {error && !items ? (
        <div className="mt-3"><LoadError title="Não foi possível carregar o quadro de hoje" message={error} onRetry={onRetry} /></div>
      ) : !items ? (
        <PageLoader />
      ) : items.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">Nenhum equipamento ativo.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Equipamento</th>
                <th className="py-2 pr-3">Última leitura</th>
                <th className="py-2 pr-3 text-right">Leituras hoje</th>
                <th className="py-2 text-right">Fora da faixa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id} className={cn(missingToday(item) && 'bg-amber-50/60')}>
                  <td className="py-2 pr-3">
                    <div className="font-bold text-charcoal-800">{item.name}</div>
                    <div className="text-xs text-slate-500">faixa {equipmentRangeText(item.minTemperature, item.maxTemperature)}</div>
                  </td>
                  <td className="py-2 pr-3">
                    {missingToday(item) && (
                      <span className="mb-1 badge badge-expiring font-bold">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {NO_READING_TODAY}
                      </span>
                    )}
                    {item.lastReading ? (
                      <div className={cn('text-sm', item.lastReading.outOfRange ? 'font-bold text-rose-700' : 'text-slate-700')}>
                        <strong>{formatTemperatureShort(item.lastReading.temperature)}</strong>
                        {' · '}{formatDateTimeBR(item.lastReading.readAt)}
                        {item.lastReading.responsibleName ? ` · ${item.lastReading.responsibleName}` : ''}
                      </div>
                    ) : (
                      !missingToday(item) && <span className="text-slate-600">—</span>
                    )}
                    {item.lastReading?.outOfRange && item.lastReading.correctiveAction && (
                      <div className="mt-0.5 text-xs text-slate-700">
                        Ação: <strong>{correctiveActionLabel(item.lastReading.correctiveAction)}</strong>
                        {item.lastReading.correctiveActionByName ? ` · ${item.lastReading.correctiveActionByName}` : ''}
                      </div>
                    )}
                    {pendingTodayText(item.pendingActionToday) && (
                      <span className="mt-1 badge badge-expired font-bold">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {ACTION_PENDING_LABEL}
                        <span className="font-semibold">· {pendingTodayText(item.pendingActionToday)}</span>
                      </span>
                    )}
                    {item.pendingActionToday === undefined && item.lastReading && isActionPending(item.lastReading) && (
                      <span className="mt-1 badge badge-expired font-bold">{ACTION_PENDING_LABEL}</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right font-bold">{item.readingsToday}</td>
                  <td className="py-2 text-right">
                    {item.outOfRangeToday > 0
                      ? <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">{item.outOfRangeToday}</span>
                      : <span className="text-slate-600">0</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Histórico ────────────────────────────────────────────
function History({ equipment, kitchenToday, onActionSaved }: { equipment: Equipment[]; kitchenToday: string | null; onActionSaved: () => void }) {
  const { toast } = useToastContext();
  const [registering, setRegistering] = useState<EquipmentReadingRow | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [rows, setRows] = useState<EquipmentReadingRow[] | null>(null);
  const [meta, setMeta] = useState<EquipmentReadingsMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const rangeInverted = Boolean(from && to && to < from);
  const periodInvalid = !from || !to || rangeInverted;

  const load = useCallback(async (params: { from: string; to: string; equipmentId: string }) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await equipmentApi.readings({
        from: params.from, to: params.to, ...(params.equipmentId ? { equipmentId: params.equipmentId } : {}),
      });
      setRows(data.data);
      setMeta(data.meta);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Padrão: últimos 7 dias da cozinha, assim que o "hoje" do servidor chega. Se /auth/me demorar ou falhar,
  // depois de 4 s usa o dia da cozinha (America/Manaus) calculado no aparelho, para o histórico não ficar vazio.
  useEffect(() => {
    if (from) return undefined;
    function start(today: string) {
      const first = shiftDate(today, -6);
      setFrom(first);
      setTo(today);
      void load({ from: first, to: today, equipmentId: '' });
    }
    if (kitchenToday) { start(kitchenToday); return undefined; }
    const timer = window.setTimeout(() => start(kitchenDayOf()), 4000);
    return () => window.clearTimeout(timer);
  }, [kitchenToday, from, load]);

  return (
    <section className="card bg-white p-4 sm:p-5" aria-labelledby="temp-hist-titulo">
      <h2 id="temp-hist-titulo" className="text-base font-bold text-charcoal-800">Histórico de leituras</h2>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => { event.preventDefault(); if (!periodInvalid && !loading) void load({ from, to, equipmentId }); }}
      >
        <div>
          <label htmlFor="hist-from" className="mb-1 block text-xs font-semibold text-slate-600">De</label>
          <input id="hist-from" type="date" className="input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label htmlFor="hist-to" className="mb-1 block text-xs font-semibold text-slate-600">Até</label>
          <input id="hist-to" type="date" className="input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="min-w-[12rem]">
          <label htmlFor="hist-equip" className="mb-1 block text-xs font-semibold text-slate-600">Equipamento</label>
          <select id="hist-equip" className="input" value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
            <option value="">Todos</option>
            {equipment.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' (desativado)'}</option>)}
          </select>
        </div>
        <button type="submit" className="btn btn-primary" disabled={loading || periodInvalid}>
          {loading ? <Spinner size="sm" className="text-white" /> : <span>Filtrar</span>}
        </button>
      </form>
      {rangeInverted && <p role="alert" className="mt-2 text-xs font-semibold text-rose-600">A data final não pode ser anterior à inicial.</p>}

      {error && (
        <div className="mt-3"><LoadError title="Não foi possível carregar o histórico" message={error} onRetry={() => { if (!periodInvalid) void load({ from, to, equipmentId }); }} /></div>
      )}

      {!error && rows && meta && (
        <>
          <p className="mt-3 text-sm text-slate-600">
            {meta.total} {meta.total === 1 ? 'leitura' : 'leituras'} no período
            {meta.outOfRange > 0 && (
              <span className="ml-2 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">
                {meta.outOfRange} fora da faixa
              </span>
            )}
            {withoutActionText(meta.withoutAction) && (
              <span className="ml-2 badge badge-expiring font-bold">{withoutActionText(meta.withoutAction)}</span>
            )}
          </p>
          {rows.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Nenhuma leitura neste período.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="text-xs font-bold uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Data e hora</th>
                    <th className="py-2 pr-3">Equipamento</th>
                    <th className="py-2 pr-3">Temperatura</th>
                    <th className="py-2 pr-3">Faixa no momento</th>
                    <th className="py-2 pr-3">Responsável</th>
                    <th className="py-2">Ação corretiva</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <tr key={row.id} className={cn(row.outOfRange && 'bg-rose-50')}>
                      <td className="py-2 pr-3 whitespace-nowrap">{formatDateTimeBR(row.readAt)}</td>
                      <td className="py-2 pr-3 font-semibold">
                        {row.equipmentName ?? row.equipment?.name ?? '—'}
                        {row.equipmentCurrentName && row.equipmentCurrentName !== row.equipmentName && (
                          <span className="block text-xs font-normal text-slate-500">hoje: {row.equipmentCurrentName}</span>
                        )}
                        {row.equipmentActive === false && <span className="block text-xs font-normal text-slate-500">(desativado)</span>}
                      </td>
                      <td className={cn('py-2 pr-3 font-bold', row.outOfRange ? 'text-rose-700' : 'text-slate-800')}>
                        {formatTemperatureShort(row.temperature)}
                        {row.outOfRange && <span className="ml-2 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">Fora da faixa</span>}
                      </td>
                      <td className="py-2 pr-3 text-slate-600">{equipmentRangeText(row.minTemperature, row.maxTemperature)}</td>
                      <td className="py-2 pr-3 text-slate-600">{row.responsibleName ?? '—'}</td>
                      <td className="py-2 text-slate-700">
                        {row.correctiveAction ? (
                          <div>
                            <div className="font-semibold">{correctiveActionLabel(row.correctiveAction)}</div>
                            {row.correctiveNote && <div className="break-words text-xs text-slate-600">{row.correctiveNote}</div>}
                            {(row.correctiveActionByName || row.correctiveActionAt) && (
                              <div className="text-xs text-slate-500">
                                {[row.correctiveActionByName, row.correctiveActionAt ? formatDateTimeBR(row.correctiveActionAt) : null].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                        ) : isActionPending(row) ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="badge badge-expired font-bold">Pendente</span>
                            <button type="button" className="btn btn-outline btn-sm" aria-label={`Registrar ação da leitura de ${formatDateTimeBR(row.readAt)}`} onClick={() => setRegistering(row)}>
                              Registrar ação
                            </button>
                          </div>
                        ) : isBeforeActionFeature(row) ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-slate-500" title="Antes do registro de ação">—<span className="ml-1 text-xs">Antes do registro de ação</span></span>
                            <button type="button" className="btn btn-ghost btn-sm text-xs text-slate-500" aria-label={`Registrar ação da leitura de ${formatDateTimeBR(row.readAt)}`} onClick={() => setRegistering(row)}>
                              Registrar ação
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {registering && (
        <CorrectiveActionModal
          reading={registering}
          onClose={() => setRegistering(null)}
          onSaved={() => {
            setRegistering(null);
            toast('Ação corretiva registrada.', 'success');
            if (!periodInvalid) void load({ from, to, equipmentId });
            onActionSaved();
          }}
        />
      )}
    </section>
  );
}

// ── Registrar ação corretiva ─────────────────────────────
function CorrectiveActionModal({ reading, onClose, onSaved }: {
  reading: EquipmentReadingRow; onClose: () => void; onSaved: () => void;
}) {
  const [action, setAction] = useState<CorrectiveAction | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    if (!action) { setError('Escolha a ação que foi feita.'); return; }
    const normalized = normalizeCorrectiveNote(note);
    if (!normalized.ok) { setError(normalized.error); return; }
    setBusy(true);
    setError('');
    try {
      // Sem responsável: no painel o servidor usa o nome da conta (ADMIN).
      await equipmentApi.addCorrectiveAction(reading.id, {
        correctiveAction: action,
        ...(normalized.value ? { correctiveNote: normalized.value } : {}),
      });
      onSaved();
    } catch (err) {
      setError(extractError(err));
      setBusy(false);
    }
  }

  return (
    <Modal title="Registrar ação" onClose={onClose} busy={busy} widthClass="max-w-lg">
      <form className="space-y-4" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <p className="text-sm text-slate-700">
          {reading.equipmentName ?? reading.equipment?.name ?? 'Equipamento'}: <strong>{formatTemperatureShort(reading.temperature)}</strong>
          {' '}(faixa {equipmentRangeText(reading.minTemperature, reading.maxTemperature)}) em {formatDateTimeBR(reading.readAt)}.
        </p>
        <fieldset>
          <legend className="mb-2 text-xs font-bold text-slate-500">O que foi feito?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {CORRECTIVE_ACTIONS.map((item) => (
              <label
                key={item}
                className={cn(
                  'flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold',
                  action === item ? 'border-brand-500 bg-brand-50 text-charcoal-800' : 'border-slate-200 text-slate-700',
                )}
              >
                <input type="radio" name="corrective-action" className="h-4 w-4" checked={action === item} disabled={busy} onChange={() => setAction(item)} />
                {CORRECTIVE_ACTION_LABEL[item]}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="corr-note" className="mb-1 block text-xs font-bold text-slate-500">Observação (opcional)</label>
          <textarea id="corr-note" className="input min-h-[80px]" maxLength={CORRECTIVE_NOTE_MAX} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
          <p className="mt-1 text-right text-xs text-slate-500">{note.length}/{CORRECTIVE_NOTE_MAX}</p>
        </div>
        <p className="text-xs text-slate-500">O registro fica no nome da sua conta, com a data e a hora de agora.</p>
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <Spinner size="sm" className="text-white" /> : <span>Registrar</span>}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Cadastro ─────────────────────────────────────────────
function EquipmentFormModal({ item, onClose, onSaved }: {
  item: Equipment | null; onClose: () => void; onSaved: (message: string) => void;
}) {
  // A faixa começa vazia no cadastro novo: não há padrão sugerido.
  const [name, setName] = useState(item?.name ?? '');
  const [storageType, setStorageType] = useState<TemperatureStorageType>(item?.storageType ?? 'REFRIGERADO');
  const [min, setMin] = useState(item ? String(item.minTemperature).replace('.', ',') : '');
  const [max, setMax] = useState(item ? String(item.maxTemperature).replace('.', ',') : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    const result = validateEquipmentForm({ name, storageType, min, max });
    if (!result.ok) { setError(result.error); return; }
    setBusy(true);
    setError('');
    try {
      // O armazenamento não muda depois de cadastrado (a API recusa): a edição manda só nome e faixa.
      if (item) {
        const { storageType: _fixed, ...editable } = result.value;
        await equipmentApi.update(item.id, editable);
      }
      else await equipmentApi.create(result.value);
      onSaved(item ? 'Equipamento atualizado.' : 'Equipamento cadastrado.');
    } catch (err) {
      setError(extractError(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={item ? 'Editar equipamento' : 'Novo equipamento'} onClose={onClose} busy={busy} widthClass="max-w-lg">
      <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <div className="sm:col-span-2">
          <label htmlFor="eq-name" className="mb-1 block text-xs font-bold text-slate-500">Nome</label>
          <input id="eq-name" className="input min-h-[44px]" maxLength={60} placeholder="Ex.: Geladeira da cozinha fria" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="eq-storage" className="mb-1 block text-xs font-bold text-slate-500">Armazenamento</label>
          <select id="eq-storage" className="input min-h-[44px]" disabled={Boolean(item)} title={item ? 'O armazenamento não muda depois de cadastrado.' : undefined} value={storageType} onChange={(e) => setStorageType(e.target.value as TemperatureStorageType)}>
            <option value="REFRIGERADO">Refrigerado</option>
            <option value="CONGELADO">Congelado</option>
          </select>
        </div>
        <div>
          <label htmlFor="eq-min" className="mb-1 block text-xs font-bold text-slate-500">Mínima (°C)</label>
          <input id="eq-min" className="input min-h-[44px]" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} />
        </div>
        <div>
          <label htmlFor="eq-max" className="mb-1 block text-xs font-bold text-slate-500">Máxima (°C)</label>
          <input id="eq-max" className="input min-h-[44px]" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
        </div>
        <p className="text-xs text-slate-500 sm:col-span-2">A faixa é a que a cozinha define para o equipamento; o sistema não sugere valores. Mudar a faixa vale para as próximas leituras; as antigas guardam a faixa de quando foram feitas.</p>
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 sm:col-span-2">{error}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <Spinner size="sm" className="text-white" /> : <span>Salvar</span>}
          </button>
        </div>
      </form>
    </Modal>
  );
}
