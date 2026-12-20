import type { CreditCardRecord } from '../types/card';

export interface SyncUser {
  username: string;
  hasPassword: boolean;
}

export interface AuthMeResponse {
  available: boolean;
  user: SyncUser | null;
}

export interface ConnectResponse {
  user?: SyncUser;
  cards?: CreditCardRecord[];
  needsPassword?: boolean;
  error?: string;
}

export interface WalletSyncResponse {
  cards?: CreditCardRecord[];
  error?: string;
}

export interface PasswordUpdateResponse {
  user?: SyncUser;
  error?: string;
}

export async function fetchAuthMe(): Promise<AuthMeResponse> {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (!res.ok) return { available: false, user: null };
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return { available: false, user: null };
    const data = (await res.json()) as { user?: SyncUser | null };
    return { available: true, user: data.user ?? null };
  } catch {
    return { available: false, user: null };
  }
}

export async function connectUsername(
  username: string,
  password?: string,
): Promise<ConnectResponse> {
  try {
    const res = await fetch('/api/auth/connect', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        ...(password ? { password } : {}),
      }),
    });
    const data = (await res.json()) as ConnectResponse;
    if (!res.ok) {
      return {
        needsPassword: data.needsPassword,
        error: data.error || 'Could not sign in.',
      };
    }
    return data;
  } catch {
    return { error: 'Sync service is unavailable right now.' };
  }
}

export async function logoutSync(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // Ignore network error on logout.
  }
}

export async function fetchRemoteWallet(): Promise<WalletSyncResponse> {
  try {
    const res = await fetch('/api/wallet', { credentials: 'same-origin' });
    if (!res.ok) return { error: 'Could not load synced cards.' };
    return (await res.json()) as WalletSyncResponse;
  } catch {
    return { error: 'Could not load synced cards.' };
  }
}

export async function saveRemoteWallet(cards: CreditCardRecord[]): Promise<WalletSyncResponse> {
  try {
    const res = await fetch('/api/wallet', {
      method: 'PUT',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cards }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      return { error: data.error || 'Could not save synced cards.' };
    }
    return (await res.json()) as WalletSyncResponse;
  } catch {
    return { error: 'Could not save synced cards.' };
  }
}

export async function setAccountPassword(password: string): Promise<PasswordUpdateResponse> {
  try {
    const res = await fetch('/api/auth/password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await res.json()) as PasswordUpdateResponse;
    if (!res.ok) {
      return { error: data.error || 'Could not set password.' };
    }
    return data;
  } catch {
    return { error: 'Could not update password.' };
  }
}

export function mergeWallets(
  remote: CreditCardRecord[],
  local: CreditCardRecord[],
): { merged: CreditCardRecord[]; localHadNewCards: boolean } {
  const seen = new Set<string>();
  const merged: CreditCardRecord[] = [];
  for (const card of remote) {
    if (card && card.id && !seen.has(card.id)) {
      seen.add(card.id);
      merged.push(card);
    }
  }
  let localHadNewCards = false;
  for (const card of local) {
    if (card && card.id && !seen.has(card.id)) {
      seen.add(card.id);
      merged.push(card);
      localHadNewCards = true;
    }
  }
  return { merged: merged.slice(0, 40), localHadNewCards };
}
