import { useState } from 'react';
import type { CreditCardRecord } from '../types/card';
import { getIssuerStyle } from '../lib/issuer';
import { getScopedAccessList, summarizeSpendRule, type SpendScope } from '../lib/search';

import hdfcIcon from '../assets/banks/hdfc.svg';
import iciciIcon from '../assets/banks/icici.svg';
import axisIcon from '../assets/banks/axis.svg';
import sbiIcon from '../assets/banks/sbi.svg';
import idfcIcon from '../assets/banks/idfc.svg';
import auIcon from '../assets/banks/au.svg';
import kotakIcon from '../assets/banks/kotak.svg';
import indusindIcon from '../assets/banks/indusind.svg';
import federalIcon from '../assets/banks/federal.svg';
import scapiaIcon from '../assets/banks/scapia.jpg';
import yesIcon from '../assets/banks/yes.svg';
import amexIcon from '../assets/banks/amex.svg';
import hsbcIcon from '../assets/banks/hsbc.svg';
import rblIcon from '../assets/banks/rbl.svg';
import scIcon from '../assets/banks/sc.svg';
import bobcardIcon from '../assets/banks/bobcard.svg';
import pnbIcon from '../assets/banks/pnb.svg';
import canaraIcon from '../assets/banks/canara.svg';
import ubiIcon from '../assets/banks/ubi.svg';
import boiIcon from '../assets/banks/boi.svg';
import indianIcon from '../assets/banks/indian.svg';
import cbiIcon from '../assets/banks/cbi.svg';
import iobIcon from '../assets/banks/iob.svg';
import ucoIcon from '../assets/banks/uco.svg';
import bomIcon from '../assets/banks/bom.svg';
import psbIcon from '../assets/banks/psb.svg';
import csbIcon from '../assets/banks/csb.svg';
import sliceIcon from '../assets/banks/slice.jpg';
import onecardIcon from '../assets/banks/onecard.jpg';

const BANK_ICON_MAP: Record<string, { src: string; fullBleed?: boolean }> = {
  'HDFC Bank': { src: hdfcIcon, fullBleed: true },
  'ICICI Bank': { src: iciciIcon },
  'Axis Bank': { src: axisIcon },
  'SBI Card': { src: sbiIcon },
  'IDFC FIRST Bank': { src: idfcIcon },
  'AU Small Finance Bank': { src: auIcon },
  'Kotak Mahindra Bank': { src: kotakIcon },
  'IndusInd Bank': { src: indusindIcon },
  'Federal Bank': { src: federalIcon },
  'Federal Bank / Scapia': { src: scapiaIcon, fullBleed: true },
  'YES Bank': { src: yesIcon },
  'American Express': { src: amexIcon, fullBleed: true },
  'HSBC India': { src: hsbcIcon },
  'RBL Bank': { src: rblIcon },
  'Standard Chartered': { src: scIcon },
  BOBCARD: { src: bobcardIcon },
  'Punjab National Bank': { src: pnbIcon, fullBleed: true },
  'Canara Bank': { src: canaraIcon },
  'Union Bank of India': { src: ubiIcon },
  'Bank of India': { src: boiIcon },
  'Indian Bank': { src: indianIcon },
  'Central Bank of India': { src: cbiIcon },
  'Indian Overseas Bank': { src: iobIcon },
  'UCO Bank': { src: ucoIcon },
  'Bank of Maharashtra': { src: bomIcon },
  'Punjab & Sind Bank': { src: psbIcon },
  'CSB Bank': { src: csbIcon },
  'slice SFB': { src: sliceIcon, fullBleed: true },
  OneCard: { src: onecardIcon, fullBleed: true },
};

function resolveBankIcon(bank: string): { src: string; fullBleed?: boolean } | null {
  const exact = BANK_ICON_MAP[bank];
  if (exact) return exact;
  const key = bank.trim().toLowerCase();
  if (!key) return null;
  if (key.includes('hdfc')) return BANK_ICON_MAP['HDFC Bank'];
  if (key.includes('icici')) return BANK_ICON_MAP['ICICI Bank'];
  if (key.includes('axis')) return BANK_ICON_MAP['Axis Bank'];
  if (key.includes('sbi') || key.includes('state bank')) return BANK_ICON_MAP['SBI Card'];
  if (key.includes('idfc')) return BANK_ICON_MAP['IDFC FIRST Bank'];
  if (key.includes('au small') || key.includes('au bank') || key === 'au') return BANK_ICON_MAP['AU Small Finance Bank'];
  if (key.includes('kotak')) return BANK_ICON_MAP['Kotak Mahindra Bank'];
  if (key.includes('indusind')) return BANK_ICON_MAP['IndusInd Bank'];
  if (key.includes('scapia')) return BANK_ICON_MAP['Federal Bank / Scapia'];
  if (key.includes('federal')) return BANK_ICON_MAP['Federal Bank'];
  if (key.includes('yes bank') || key === 'yes') return BANK_ICON_MAP['YES Bank'];
  if (key.includes('american express') || key.includes('amex')) return BANK_ICON_MAP['American Express'];
  if (key.includes('hsbc')) return BANK_ICON_MAP['HSBC India'];
  if (key.includes('rbl')) return BANK_ICON_MAP['RBL Bank'];
  if (key.includes('standard chartered') || key === 'sc' || key === 'scb') return BANK_ICON_MAP['Standard Chartered'];
  if (key.includes('bobcard') || key.includes('baroda')) return BANK_ICON_MAP['BOBCARD'];
  if (key.includes('punjab & sind') || key.includes('punjab and sind') || key === 'psb') {
    return BANK_ICON_MAP['Punjab & Sind Bank'];
  }
  if (key.includes('punjab national') || key === 'pnb') return BANK_ICON_MAP['Punjab National Bank'];
  if (key.includes('canara')) return BANK_ICON_MAP['Canara Bank'];
  if (key.includes('union bank') || key === 'ubi') return BANK_ICON_MAP['Union Bank of India'];
  if (key.includes('central bank') || key === 'cbi') return BANK_ICON_MAP['Central Bank of India'];
  if (key.includes('indian overseas') || key === 'iob') return BANK_ICON_MAP['Indian Overseas Bank'];
  if (key.includes('indian bank')) return BANK_ICON_MAP['Indian Bank'];
  if (key.includes('bank of maharashtra') || key === 'bom') return BANK_ICON_MAP['Bank of Maharashtra'];
  if (key.includes('bank of india') || key === 'boi') return BANK_ICON_MAP['Bank of India'];
  if (key.includes('uco')) return BANK_ICON_MAP['UCO Bank'];
  if (key.includes('csb')) return BANK_ICON_MAP['CSB Bank'];
  if (key.includes('slice')) return BANK_ICON_MAP['slice SFB'];
  if (key.includes('onecard') || key.includes('one card')) return BANK_ICON_MAP['OneCard'];
  return null;
}

export function IssuerMark({ bank, size = 'md' }: { bank: string; size?: 'sm' | 'md' | 'lg' }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const { code, bg, fg } = getIssuerStyle(bank);
  const icon = resolveBankIcon(bank);
  const dims =
    size === 'sm'
      ? 'h-6 w-6 rounded-md text-[10px]'
      : size === 'lg'
        ? 'h-10 w-10 rounded-xl text-xs'
        : 'h-8 w-8 rounded-lg text-[11px]';
  const pad = size === 'sm' ? 'p-[3px]' : size === 'lg' ? 'p-1.5' : 'p-1';

  if (icon && failedSrc !== icon.src) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden ring-1 ring-inset ring-black/10 dark:ring-white/15 ${dims} ${icon.fullBleed ? '' : `bg-white ${pad}`}`}
        aria-hidden="true"
      >
        <img
          src={icon.src}
          alt=""
          onError={() => setFailedSrc(icon.src)}
          className={`h-full w-full ${icon.fullBleed ? 'object-cover' : 'object-contain'}`}
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-semibold tracking-tight ring-1 ring-inset ring-black/5 dark:ring-white/15 ${dims} ${bg} ${fg}`}
      aria-hidden="true"
    >
      {code}
    </span>
  );
}

export function SpendPill({
  card,
  scope = 'all',
  compact = false,
}: {
  card: CreditCardRecord;
  scope?: SpendScope;
  compact?: boolean;
}) {
  const active = getScopedAccessList(card, scope);
  if (active.length === 0) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-[5px] border border-line bg-surface-tint px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.03em] text-ink-subtle tabular-nums">
        No lounge
      </span>
    );
  }
  const hasRequired = active.some(
    (a) => a.spendCondition?.required && a.spendCondition.amountInr !== 0,
  );
  if (!hasRequired) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-[5px] border border-emerald-200/90 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.03em] text-emerald-800 tabular-nums dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
        No spend
      </span>
    );
  }
  const label = summarizeSpendRule(card, scope, compact);
  const fullLabel = compact ? summarizeSpendRule(card, scope, false) : undefined;
  return (
    <span
      title={fullLabel}
      className="inline-flex max-w-full items-center truncate whitespace-nowrap rounded-[5px] border border-amber-200/90 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.02em] text-amber-800 tabular-nums dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300"
    >
      {label}
    </span>
  );
}

export function AccessChips({ card }: { card: CreditCardRecord }) {
  const tags = [
    card.domesticAirport.available ? 'DOM' : null,
    card.internationalAirport.available ? 'INTL' : null,
    card.railway.available ? 'RAIL' : null,
  ].filter((t): t is string => Boolean(t));

  if (tags.length === 0) {
    return <span className="font-mono text-xs text-ink-subtle">—</span>;
  }

  return (
    <div className="flex items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className="rounded-[4px] border border-line bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] font-medium tracking-[0.05em] text-ink-muted"
        >
          {tag}
        </span>
      ))}
    </div>
  );
}
