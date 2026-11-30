import { Package, Refrigerator, Snowflake } from 'lucide-react';
import type { StorageType } from '@/types';
import { cn } from '@/utils/cn';

const ICON = { REFRIGERADO: Refrigerator, CONGELADO: Snowflake, AMBIENTE: Package } as const;
const COLOR = { REFRIGERADO: 'text-sky-600', CONGELADO: 'text-indigo-600', AMBIENTE: 'text-amber-600' } as const;

/** Ícone e cor de cada armazenamento (Refrigerado, Congelado, Ambiente). */
export function StorageIcon({ type, className, label }: { type: StorageType; className?: string; label?: string }) {
  const Icon = ICON[type];
  return label
    ? <Icon className={cn(COLOR[type], className)} aria-label={label} />
    : <Icon className={cn(COLOR[type], className)} aria-hidden="true" />;
}
