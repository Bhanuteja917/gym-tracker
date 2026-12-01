import { cn } from '@/lib/utils';

/** The SetStack mark (Chalk & Iron: orange and chalk bars). */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn('size-16', className)} role="img" aria-label="SetStack">
      <rect x="22" y="8" width="36" height="14" rx="7" fill="#FF6B2C" />
      <rect x="10" y="25" width="44" height="14" rx="7" fill="#F1EFE8" />
      <rect x="6" y="42" width="36" height="14" rx="7" fill="#FF6B2C" />
    </svg>
  );
}
