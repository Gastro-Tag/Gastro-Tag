import { Check } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface FilterOption<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  label: string;
  options: FilterOption<T>[];
  /** Opções marcadas; vazio = sem filtro. */
  selected: T[];
  onChange: (next: T[]) => void;
  /** Com `false`, marca só uma: tocar outra troca, tocar a marcada desmarca. */
  multiple?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}

/** Filtro em botões lado a lado: as opções ficam à vista, sem abrir caixa de seleção. */
export function FilterChips<T extends string>({
  label, options, selected, onChange, multiple = true, disabled = false, title, className,
}: Props<T>) {
  function toggle(value: T) {
    const isOn = selected.includes(value);
    if (multiple) onChange(isOn ? selected.filter((item) => item !== value) : [...selected, value]);
    else onChange(isOn ? [] : [value]);
  }

  return (
    <div role="group" aria-label={label} title={title} className={cn('min-w-0', className)}>
      <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
        {label}
        {multiple && <span className="ml-1 font-semibold normal-case tracking-normal text-slate-500">(pode marcar mais de um)</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const on = selected.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => toggle(option.value)}
              className={cn(
                'inline-flex min-h-[32px] items-center gap-1 rounded-full border px-3 text-xs font-bold transition-colors',
                'disabled:cursor-not-allowed disabled:opacity-50',
                on
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-charcoal-800',
              )}
            >
              {on && multiple && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
