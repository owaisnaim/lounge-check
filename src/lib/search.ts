import type { CreditCardRecord, SpendCondition } from '../types/card';

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();
}

export function searchCards(cards: CreditCardRecord[], query: string, limit = 8): CreditCardRecord[] {
  const q = normalize(query);
  if (!q) return cards.slice(0, limit);

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ card: CreditCardRecord; score: number }> = [];

  for (const card of cards) {
    const name = normalize(card.name);
    const bank = normalize(card.bank);
    const full = `${bank} ${name}`;
    const aliases = card.aliases.map(normalize);
    const networks = card.network.map(normalize).join(' ');
    const haystack = `${full} ${aliases.join(' ')} ${networks}`;

    let score = 0;

    if (name === q || full === q || aliases.includes(q)) {
      score += 120;
    } else if (name.startsWith(q) || full.startsWith(q)) {
      score += 80;
    } else if (aliases.some((a) => a.startsWith(q))) {
      score += 70;
    } else if (full.includes(q)) {
      score += 45;
    } else if (aliases.some((a) => a.includes(q))) {
      score += 35;
    }

    const matchedTokens = tokens.filter((t) => haystack.includes(t)).length;
    if (matchedTokens === tokens.length) {
      score += 30;
      if (tokens.every((t) => full.includes(t))) {
        score += 15;
      }
    } else if (score === 0) {
      continue;
    }

    scored.push({ card, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.card.name.localeCompare(b.card.name))
    .slice(0, limit)
    .map((item) => item.card);
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function hasAnySpendCondition(card: CreditCardRecord): boolean {
  return Boolean(
    (card.domesticAirport?.available && card.domesticAirport.spendCondition?.required) ||
      (card.internationalAirport?.available && card.internationalAirport.spendCondition?.required) ||
      (card.railway?.available && card.railway.spendCondition?.required),
  );
}

export function hasAnyLounge(card: CreditCardRecord): boolean {
  return Boolean(
    card.domesticAirport?.available ||
      card.internationalAirport?.available ||
      card.railway?.available,
  );
}

export function isSpendFreeLoungeCard(card: CreditCardRecord): boolean {
  return hasAnyLounge(card) && !hasAnySpendCondition(card);
}

export function getSpendToneClass(card: CreditCardRecord): string {
  if (!hasAnyLounge(card)) return 'text-ink-subtle';
  return hasAnySpendCondition(card) ? 'text-amber-700' : 'text-emerald-700';
}

export type SpendScope = 'all' | 'domestic' | 'international' | 'railway';

export function getScopedAccessList(card: CreditCardRecord, scope: SpendScope = 'all') {
  if (scope === 'domestic') return card.domesticAirport?.available ? [card.domesticAirport] : [];
  if (scope === 'international') {
    return card.internationalAirport?.available ? [card.internationalAirport] : [];
  }
  if (scope === 'railway') return card.railway?.available ? [card.railway] : [];
  return [
    card.domesticAirport?.available ? card.domesticAirport : null,
    card.internationalAirport?.available ? card.internationalAirport : null,
    card.railway?.available ? card.railway : null,
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));
}

export function formatCompactFee(amountInr?: number): string | null {
  if (typeof amountInr !== 'number') return null;
  if (amountInr === 0) return 'Free';
  if (amountInr >= 100000) {
    const lakhs = amountInr / 100000;
    return `₹${Number.isInteger(lakhs) ? lakhs : lakhs.toFixed(1)}L`;
  }
  if (amountInr >= 1000) {
    const k = amountInr / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${amountInr}`;
}

export function formatCompactPeriod(periodLabel?: string): string {
  if (!periodLabel) return 'period';
  return periodLabel
    .replace(/previous\s+calendar\s+quarter/gi, 'prev. qtr')
    .replace(/prev\.\s*calendar\s+quarter/gi, 'prev. qtr')
    .replace(/calendar\s+quarter/gi, 'qtr')
    .replace(/prev\.\s*quarter\s*\(26th–25th cycle\)/gi, 'prev. qtr')
    .replace(/prev\.\s*3\s+calendar\s+months/gi, 'prev. 3 mo')
    .replace(/previous\s+calendar\s+month/gi, 'prev. mo')
    .replace(/prev\.\s*calendar\s+month/gi, 'prev. mo')
    .replace(/prev\.\s*month\s*\/\s*billing cycle/gi, 'prev. mo')
    .replace(/prev\.\s*month/gi, 'prev. mo')
    .replace(/annual spend \(renewal\)/gi, 'annual')
    .replace(/annual milestone \(Neon\)/gi, 'annual (Neon)');
}

export function formatCompactVisits(visitsLabel: string): string {
  const s = visitsLabel.trim();
  if (/^unlimited$/i.test(s)) return 'Unlimited';
  const maxQtr = s.match(/max\s+(\d+)\s*\/\s*qtr/i);
  if (maxQtr) return `${maxQtr[1]} / qtr`;
  const perQtr = s.match(/\((\d+)\s*\/\s*qtr\)/i);
  if (perQtr) return `${perQtr[1]} / qtr`;
  return s
    .replace(/^Up to\s+/i, '')
    .replace(/\s*\/\s*quarter$/i, ' / qtr')
    .replace(/\s*\/\s*year$/i, ' / yr')
    .replace(/\s*\/\s*month$/i, ' / mo');
}

export function getQuarterlySpendSortValue(
  card: CreditCardRecord,
  scope: SpendScope = 'all',
): number {
  const active = getScopedAccessList(card, scope);
  if (active.length === 0) return Number.POSITIVE_INFINITY;

  const amounts = active.map((a) => normalizeSpendToQuarter(a.spendCondition));
  return Math.max(...amounts);
}

function normalizeSpendToQuarter(cond?: SpendCondition): number {
  if (!cond?.required) return 0;
  if (typeof cond.amountInr !== 'number') return Number.MAX_SAFE_INTEGER;
  if (cond.amountInr <= 0) return 0;

  if (cond.period === 'calendar_month' || cond.period === 'billing_cycle') {
    return cond.amountInr * 3;
  }
  if (cond.period === 'annual') {
    return cond.amountInr / 4;
  }
  if (cond.period === 'calendar_quarter' || cond.period === 'prev_3_months') {
    return cond.amountInr;
  }

  const label = (cond.periodLabel || '').toLowerCase();
  if (label.includes('billing') || (/\bmonth\b|\bmo\b/.test(label) && !/3\s*mo/.test(label))) {
    return cond.amountInr * 3;
  }
  if (/\bannual\b|\byear\b|\byr\b/.test(label)) {
    return cond.amountInr / 4;
  }
  return cond.amountInr;
}

export function summarizeSpendRule(
  card: CreditCardRecord,
  scope: SpendScope = 'all',
  compact = false,
): string {
  const active = getScopedAccessList(card, scope).map((a) => a.spendCondition).filter(Boolean);

  if (active.length === 0) return '—';

  const required = active.filter((c) => c.required && typeof c.amountInr === 'number' && c.amountInr > 0);
  if (required.length === 0) {
    return active.some((c) => c.required && c.amountInr !== 0)
      ? compact
        ? 'Spend req.'
        : 'Spend required'
      : 'None';
  }

  const unique = new Map<string, string>();
  for (const cond of required) {
    const period = compact
      ? formatCompactPeriod(cond.periodLabel)
      : cond.periodLabel || 'period';
    const label = `${formatInr(cond.amountInr!)} / ${period}`;
    unique.set(label, label);
  }

  return Array.from(unique.values()).join(' · ');
}
