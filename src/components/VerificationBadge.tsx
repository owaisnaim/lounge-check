import type { CreditCardRecord } from '../types/card';
import { formatDate } from '../lib/search';

interface VerificationBadgeProps {
  card: CreditCardRecord;
}

export function VerificationBadge({ card }: VerificationBadgeProps) {
  const isLive = card.verificationType === 'live_web';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.04em] tabular-nums ${
        isLive
          ? 'border-sky-200/90 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300'
          : 'border-line bg-surface-tint text-ink-muted'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${isLive ? 'bg-sky-600 dark:bg-sky-400' : 'bg-emerald-600 dark:bg-emerald-400'}`}
        aria-hidden="true"
      />
      <span>{isLive ? 'Live web' : 'Verified'}</span>
      <span className="opacity-40">·</span>
      <span>{formatDate(card.lastVerified)}</span>
    </span>
  );
}
