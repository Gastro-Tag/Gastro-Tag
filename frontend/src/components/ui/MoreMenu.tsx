import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface MoreMenuItem {
  key: string;
  label: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** Ação rara e irreversível: vai ao fim da lista, separada e em vermelho. */
  danger?: boolean;
}

/**
 * Botão "Mais…" com ações raras, em padrão de revelação (botão com aria-expanded e uma lista de botões; não é
 * um role=menu). Fecha ao escolher, com Esc ou ao tocar fora; o foco volta ao "Mais…".
 */
export function MoreMenu({ items, label = 'Mais…', ariaLabel }: { items: MoreMenuItem[]; label?: string; ariaLabel?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  const regular = items.filter((item) => !item.danger);
  const dangerous = items.filter((item) => item.danger);

  function renderItem(item: MoreMenuItem) {
    return (
      <button
        key={item.key}
        type="button"
        disabled={item.disabled}
        // O foco volta ao "Mais…" antes de a ação abrir um diálogo: é para onde ele devolve o foco ao fechar.
        onClick={() => { trigger.current?.focus(); setOpen(false); item.onSelect(); }}
        className={cn(
          'flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold disabled:opacity-50',
          item.danger ? 'text-rose-700 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-100',
        )}
      >
        {item.label}
      </button>
    );
  }

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        className="btn btn-outline btn-sm"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" /> {label}
      </button>
      {open && (
        <div id={menuId} className="absolute right-0 z-30 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-1 shadow-card-lg">
          {regular.map(renderItem)}
          {dangerous.length > 0 && regular.length > 0 && <div aria-hidden="true" className="my-1 border-t border-slate-100" />}
          {dangerous.map(renderItem)}
        </div>
      )}
    </div>
  );
}
