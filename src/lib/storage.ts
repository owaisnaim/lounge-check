import type { CreditCardRecord, LoungeAccess } from '../types/card';

const WALLET_STORAGE_KEY = 'loungecheck.wallet.v1';
const MAX_WALLET_CARDS = 40;

export function normalizeLoungeAccess(raw: Partial<LoungeAccess> | undefined): LoungeAccess {
  const available = Boolean(raw?.available);
  const spend = raw?.spendCondition;
  const required = Boolean(available && spend?.required);
  return {
    available,
    visitsPerQuarter: typeof raw?.visitsPerQuarter === 'number' ? raw.visitsPerQuarter : undefined,
    visitsPerYear: typeof raw?.visitsPerYear === 'number' ? raw.visitsPerYear : undefined,
    unlimited: Boolean(raw?.unlimited),
    visitsLabel:
      typeof raw?.visitsLabel === 'string' && raw.visitsLabel.trim()
        ? raw.visitsLabel.trim()
        : available
          ? 'Included'
          : 'Not included',
    network: typeof raw?.network === 'string' && raw.network.trim() ? raw.network.trim() : undefined,
    accessMethod:
      typeof raw?.accessMethod === 'string' && raw.accessMethod.trim()
        ? raw.accessMethod.trim()
        : undefined,
    spendCondition: {
      required,
      amountInr: required && typeof spend?.amountInr === 'number' ? spend.amountInr : undefined,
      period: spend?.period,
      periodLabel:
        typeof spend?.periodLabel === 'string' && spend.periodLabel.trim()
          ? spend.periodLabel.trim()
          : undefined,
      waiverNote:
        typeof spend?.waiverNote === 'string' && spend.waiverNote.trim()
          ? spend.waiverNote.trim()
          : undefined,
      exclusions:
        typeof spend?.exclusions === 'string' && spend.exclusions.trim()
          ? spend.exclusions.trim()
          : undefined,
    },
    guestAccess:
      typeof raw?.guestAccess === 'string' && raw.guestAccess.trim()
        ? raw.guestAccess.trim()
        : undefined,
    notes: typeof raw?.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined,
  };
}

export function normalizeCardRecord(raw: CreditCardRecord): CreditCardRecord {
  return {
    ...raw,
    aliases: Array.isArray(raw.aliases) ? raw.aliases : [],
    network: Array.isArray(raw.network) ? raw.network : [],
    domesticAirport: normalizeLoungeAccess(raw.domesticAirport),
    internationalAirport: normalizeLoungeAccess(raw.internationalAirport),
    railway: normalizeLoungeAccess(raw.railway),
    sourceUrls: Array.isArray(raw.sourceUrls) ? raw.sourceUrls : [],
  };
}

export function loadWalletCards(): CreditCardRecord[] {
  try {
    const raw = window.localStorage.getItem(WALLET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as CreditCardRecord[]).slice(0, MAX_WALLET_CARDS).map(normalizeCardRecord);
  } catch {
    return [];
  }
}

export function saveWalletCards(cards: CreditCardRecord[]): void {
  try {
    window.localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(cards.slice(0, MAX_WALLET_CARDS)));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function cardDedupeKey(card: Pick<CreditCardRecord, 'bank' | 'name'>): string {
  const bankKey = card.bank
    .toLowerCase()
    .replace(/\b(small finance bank|bank|card|india|ltd|limited)\b/g, '')
    .replace(/[^a-z0-9]+/g, '');
  let nameKey = card.name
    .toLowerCase()
    .replace(/\b(credit\s*card|credit|card|small finance bank|bank|india|ltd|limited)\b/g, '')
    .replace(/\+/g, 'plus')
    .replace(/[^a-z0-9]+/g, '');
  if (bankKey.length >= 3 && nameKey !== bankKey) {
    const stripped = nameKey.replaceAll(bankKey, '');
    if (stripped.length >= 2) nameKey = stripped;
  }
  return `${bankKey}|${nameKey}`;
}

export function dedupeWalletCards(cards: CreditCardRecord[]): CreditCardRecord[] {
  const byId = new Set<string>();
  const keyToIdx = new Map<string, number>();
  const out: CreditCardRecord[] = [];
  for (const card of cards) {
    if (!card?.id || byId.has(card.id)) continue;
    byId.add(card.id);
    const dKey = cardDedupeKey(card);
    const existingIdx = dKey !== '|' ? keyToIdx.get(dKey) : undefined;
    if (existingIdx !== undefined) {
      const existing = out[existingIdx];
      // Keep live_web snapshot if either copy is live-verified, filling missing fee fields from curated.
      if (card.verificationType === 'live_web' && existing.verificationType !== 'live_web') {
        out[existingIdx] = {
          ...card,
          annualFeeInr: card.annualFeeInr ?? existing.annualFeeInr,
          annualFeeNote: card.annualFeeNote ?? existing.annualFeeNote,
        };
      } else if (existing.verificationType === 'live_web' && card.verificationType !== 'live_web') {
        out[existingIdx] = {
          ...existing,
          annualFeeInr: existing.annualFeeInr ?? card.annualFeeInr,
          annualFeeNote: existing.annualFeeNote ?? card.annualFeeNote,
        };
      }
      continue;
    }
    keyToIdx.set(dKey, out.length);
    out.push(card);
  }
  return out;
}

export function syncWalletWithCurated(
  wallet: CreditCardRecord[],
  curated: CreditCardRecord[],
): CreditCardRecord[] {
  const curatedById = new Map(curated.map((c) => [c.id, c]));
  const updated = wallet.map((entry) => {
    const safe = normalizeCardRecord(entry);
    const curatedMatch = curatedById.get(safe.id);
    if (safe.verificationType === 'curated') {
      return curatedMatch ?? safe;
    }
    if (curatedMatch && typeof safe.annualFeeInr !== 'number' && typeof curatedMatch.annualFeeInr === 'number') {
      return {
        ...safe,
        annualFeeInr: curatedMatch.annualFeeInr,
        annualFeeNote: safe.annualFeeNote ?? curatedMatch.annualFeeNote,
      };
    }
    return safe;
  });
  return dedupeWalletCards(updated);
}
