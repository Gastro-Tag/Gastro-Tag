import { cn } from '@/utils/cn';

export type ProductStatus = 'valid' | 'expiring' | 'expired' | 'recent' | 'no_lot';

interface StatusBadgeProps {
  status: ProductStatus;
  label?: string;
  className?: string;
}

const config: Record<ProductStatus, { cls: string; default: string }> = {
  valid:    { cls: 'badge-valid',    default: 'OK' },
  expiring: { cls: 'badge-expiring', default: 'Atenção' },
  expired:  { cls: 'badge-expired',  default: 'Crítico' },
  recent:   { cls: 'badge-recent',   default: 'Recente' },
  no_lot:   { cls: 'badge-neutral', default: 'Sem lote' },
};

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const item = config[status] ?? config.valid;
  return (
    <span className={cn('badge', item.cls, className)}>
      <span>{label ?? item.default}</span>
    </span>
  );
}
