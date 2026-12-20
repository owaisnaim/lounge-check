import type { CreditCardRecord, LookupApiResponse } from '../types/card';
import { normalizeCardRecord } from './storage';

const CACHE_STORAGE_KEY = 'loungecheck.live_cache.v1';
const MAX_CACHE_ENTRIES = 30;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CacheEntry {
  key: string;
  cachedAt: number;
  card: CreditCardRecord;
}

function readCache(): CacheEntry[] {
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return (parsed as CacheEntry[]).filter(
      (item) => item && item.key && item.card && now - item.cachedAt < CACHE_TTL_MS,
    );
  } catch {
    return [];
  }
}

function writeCache(entries: CacheEntry[]): void {
  try {
    window.localStorage.setItem(
      CACHE_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_CACHE_ENTRIES)),
    );
  } catch {
    // Ignore storage errors.
  }
}

function normalizeKey(cardName: string): string {
  return cardName.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getCachedLookup(cardName: string): CreditCardRecord | null {
  const key = normalizeKey(cardName);
  const entries = readCache();
  const idx = entries.findIndex((item) => item.key === key);
  if (idx === -1) return null;

  const hit = entries[idx];
  // Move hit to front (LRU).
  const reordered = [hit, ...entries.slice(0, idx), ...entries.slice(idx + 1)];
  writeCache(reordered);
  return normalizeCardRecord(hit.card);
}

function setCachedLookup(cardName: string, card: CreditCardRecord): void {
  const key = normalizeKey(cardName);
  const entries = readCache().filter((item) => item.key !== key);
  writeCache([{ key, cachedAt: Date.now(), card }, ...entries].slice(0, MAX_CACHE_ENTRIES));
}

export async function runLiveLookup(
  cardName: string,
  options?: { bypassCache?: boolean },
): Promise<LookupApiResponse> {
  if (!options?.bypassCache) {
    const cached = getCachedLookup(cardName);
    if (cached) {
      return { configured: true, card: cached };
    }
  }

  try {
    const res = await fetch('/api/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cardName }),
    });

    const data = (await res.json()) as LookupApiResponse;
    if (res.ok && data.card) {
      const normalized = normalizeCardRecord(data.card);
      setCachedLookup(cardName, normalized);
      return { ...data, card: normalized };
    }
    return data;
  } catch {
    return {
      configured: false,
      error: 'Could not reach /api/lookup. Check that the server is running or GEMINI_API_KEY is set.',
    };
  }
}
