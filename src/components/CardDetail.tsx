import {
  ArrowLeft,
  Check,
  ExternalLink,
  Globe,
  Plane,
  Plus,
  RefreshCw,
  TrainFront,
} from 'lucide-react';
import type { CreditCardRecord, LoungeAccess } from '../types/card';
import { formatInr } from '../lib/search';
import { IssuerMark } from './CardParts';
import { VerificationBadge } from './VerificationBadge';

interface CardDetailProps {
  card: CreditCardRecord;
  inWallet: boolean;
  onToggleWallet: (card: CreditCardRecord) => void;
  onReverifyLive: (cardName: string) => void;
  liveLoading: boolean;
  backLabel?: string;
  onClose?: () => void;
}

function getSourceHostname(url: string, fallback: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return fallback;
  }
}

function BenefitPanel({
  code,
  title,
  icon,
  access,
}: {
  code: string;
  title: string;
  icon: React.ReactNode;
  access: LoungeAccess;
}) {
  const spend = access.spendCondition ?? { required: false };
  const details = [
    access.network ? `Network: ${access.network}` : null,
    access.accessMethod || null,
    access.guestAccess ? `Guests: ${access.guestAccess}` : null,
    spend.waiverNote || null,
    spend.exclusions ? `Excluded: ${spend.exclusions}` : null,
    access.notes || null,
  ].filter((item): item is string => Boolean(item));

  return (
    <div
      className={`flex flex-col rounded-xl border p-4 sm:p-5 ${
        access.available
          ? 'border-line bg-surface'
          : 'border-dashed border-line bg-canvas/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-ink-muted">
          {icon}
          <span>{code}</span>
          <span className="text-ink-subtle">·</span>
          <span className="font-sans text-[11px] font-medium normal-case tracking-normal text-ink-subtle">
            {title}
          </span>
        </span>
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            access.available ? 'bg-emerald-500' : 'bg-line-strong'
          }`}
          aria-hidden="true"
        />
      </div>

      <div
        className={`mt-3 font-mono text-lg font-semibold tracking-tight tabular-nums sm:text-xl ${
          access.available ? 'text-ink' : 'text-ink-subtle'
        }`}
      >
        {access.visitsLabel || (access.available ? 'Included' : 'Not included')}
      </div>

      <div className="mt-2.5">
        {!access.available ? (
          <span className="inline-flex items-center rounded-[5px] border border-line bg-surface-tint px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.03em] text-ink-subtle">
            Not included
          </span>
        ) : !spend.required || !spend.amountInr ? (
          <span className="inline-flex items-center rounded-[5px] border border-emerald-200/90 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.03em] text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
            No spend req
          </span>
        ) : (
          <span className="inline-flex items-center rounded-[5px] border border-amber-200/90 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.02em] text-amber-800 tabular-nums dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
            {formatInr(spend.amountInr)} / {spend.periodLabel || 'period'}
          </span>
        )}
      </div>

      {details.length > 0 && (
        <ul className="mt-4 space-y-1.5 border-t border-dashed border-line pt-3 text-xs leading-relaxed text-ink-muted">
          {details.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CardDetail({
  card,
  inWallet,
  onToggleWallet,
  onReverifyLive,
  liveLoading,
  backLabel = 'Back',
  onClose,
}: CardDetailProps) {
  return (
    <section className="space-y-3.5 sm:space-y-4">
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-md py-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
          <span>{backLabel}</span>
        </button>
      )}

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        {/* Pass stub header */}
        <div className="flex flex-col gap-3.5 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-center gap-3">
            <IssuerMark bank={card.bank} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                <span>{card.bank}</span>
                {card.network.length > 0 && (
                  <>
                    <span className="text-ink-subtle">·</span>
                    <span>{card.network.join(' / ')}</span>
                  </>
                )}
                {card.status === 'discontinued_new' && (
                  <span className="rounded-[4px] border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
                    Legacy
                  </span>
                )}
              </div>
              <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                {card.name}
              </h2>
              {typeof card.annualFeeInr === 'number' && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                  <span
                    className={`inline-flex items-center rounded-[5px] border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.03em] ${
                      card.annualFeeInr === 0
                        ? 'border-emerald-200/90 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-line bg-canvas text-ink'
                    }`}
                  >
                    {card.annualFeeInr === 0
                      ? 'LTF · ₹0 / yr'
                      : `${formatInr(card.annualFeeInr)} / yr + GST`}
                  </span>
                  {card.annualFeeNote && (
                    <span className="text-ink-muted">{card.annualFeeNote}</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onToggleWallet(card)}
            className={`inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors sm:w-auto ${
              inWallet
                ? 'border-ink bg-ink text-surface hover:bg-ink/90'
                : 'border-line bg-surface text-ink shadow-sm hover:border-ink'
            }`}
          >
            {inWallet ? (
              <>
                <Check className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Saved in My Cards</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Add to My Cards</span>
              </>
            )}
          </button>
        </div>

        {/* Perforated tear divider */}
        <div className="ticket-perforation" aria-hidden="true" />

        {/* 3-column pass benefit compartments */}
        <div className="grid grid-cols-1 gap-3 bg-canvas/35 p-4 sm:grid-cols-3 sm:gap-4 sm:p-6">
          <BenefitPanel
            code="DOM"
            title="Airport"
            icon={<Plane className="h-3.5 w-3.5 text-ink-subtle" strokeWidth={1.75} />}
            access={card.domesticAirport}
          />
          <BenefitPanel
            code="INTL"
            title="Airport"
            icon={<Globe className="h-3.5 w-3.5 text-ink-subtle" strokeWidth={1.75} />}
            access={card.internationalAirport}
          />
          <BenefitPanel
            code="RAIL"
            title="Lounge"
            icon={<TrainFront className="h-3.5 w-3.5 text-ink-subtle" strokeWidth={1.75} />}
            access={card.railway}
          />
        </div>

        {/* Perforated tear divider */}
        <div className="ticket-perforation" aria-hidden="true" />

        {/* Verification & sources stub footer */}
        <div className="flex flex-col gap-3 bg-surface px-4 py-3.5 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <VerificationBadge card={card} />
            <button
              type="button"
              disabled={liveLoading}
              onClick={() => onReverifyLive(`${card.bank} ${card.name}`)}
              className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-ink disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${liveLoading ? 'animate-spin' : ''}`}
                strokeWidth={1.8}
              />
              <span>{liveLoading ? 'Checking web…' : 'Re-verify live'}</span>
            </button>
          </div>

          {card.sourceUrls.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {card.sourceUrls.slice(0, 5).map((source) => {
                const host = getSourceHostname(source.url, source.label);
                return (
                  <a
                    key={source.url}
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-[180px] items-center gap-1 rounded-md border border-line bg-canvas/70 px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
                    title={source.label}
                  >
                    <span className="truncate">{host}</span>
                    <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" strokeWidth={1.8} />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
