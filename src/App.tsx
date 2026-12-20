import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Monitor, Moon, Plus, Sun, Ticket, X } from 'lucide-react';
import { CURATED_CARDS } from './data/cards';
import type { CreditCardRecord } from './types/card';
import { formatCompactFee, isSpendFreeLoungeCard, searchCards } from './lib/search';
import {
  cardDedupeKey,
  loadWalletCards,
  saveWalletCards,
  syncWalletWithCurated,
} from './lib/storage';
import { runLiveLookup } from './lib/liveLookup';
import {
  connectUsername,
  fetchAuthMe,
  fetchRemoteWallet,
  logoutSync,
  mergeWallets,
  saveRemoteWallet,
  setAccountPassword,
  type SyncUser,
} from './lib/sync';
import { AccessChips, IssuerMark, SpendPill } from './components/CardParts';
import { SearchBar } from './components/SearchBar';
import { CardDetail } from './components/CardDetail';
import { WalletCompare, type SyncStatus } from './components/WalletCompare';

type ViewMode = 'lookup' | 'wallet';
type DirectoryFilter = 'all' | 'railway' | 'international' | 'no_spend';

interface HistoryRouteState {
  view: ViewMode;
  cardId: string | null;
  liveCard?: CreditCardRecord | null;
}

type ThemeMode = 'auto' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'loungecheck.theme.v1';

function getInitialThemeMode(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage errors.
  }
  return 'auto';
}

function nextThemeMode(current: ThemeMode): ThemeMode {
  if (current === 'auto') return 'light';
  if (current === 'light') return 'dark';
  return 'auto';
}

function buildRouteUrl(view: ViewMode, cardId: string | null): string {
  if (view === 'wallet') return '/';
  if (cardId) return `/?card=${encodeURIComponent(cardId)}`;
  return '/lookup';
}

function resolveCardById(
  cardId: string | null,
  walletCards: CreditCardRecord[],
  stateCard?: CreditCardRecord | null,
): CreditCardRecord | null {
  if (!cardId) return null;
  if (stateCard && stateCard.id === cardId) return stateCard;
  return (
    CURATED_CARDS.find((c) => c.id === cardId) ??
    walletCards.find((c) => c.id === cardId) ??
    null
  );
}

function readLocationRoute(walletCards: CreditCardRecord[]): {
  view: ViewMode;
  card: CreditCardRecord | null;
} {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const cardId = params.get('card');
  if (cardId) {
    const histState = window.history.state as HistoryRouteState | null;
    return {
      view: 'lookup',
      card: resolveCardById(cardId, walletCards, histState?.liveCard),
    };
  }
  if (path === '/lookup') {
    return { view: 'lookup', card: null };
  }
  return { view: 'wallet', card: null };
}

const ISSUER_COUNT = new Set(CURATED_CARDS.map((c) => c.bank)).size;

const BANK_ORDER = [
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'SBI Card',
  'IDFC FIRST Bank',
  'AU Small Finance Bank',
  'Kotak Mahindra Bank',
  'IndusInd Bank',
  'Federal Bank',
  'YES Bank',
  'American Express',
  'HSBC India',
  'RBL Bank',
  'BOBCARD',
  'Standard Chartered',
  'CSB Bank',
  'slice SFB',
  'OneCard',
];

function sortBanks(a: string, b: string): number {
  const ia = BANK_ORDER.indexOf(a);
  const ib = BANK_ORDER.indexOf(b);
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;
  return a.localeCompare(b);
}

export default function App() {
  const initialWallet = useMemo(
    () => syncWalletWithCurated(loadWalletCards(), CURATED_CARDS),
    [],
  );
  const initialRoute = useMemo(() => readLocationRoute(initialWallet), [initialWallet]);

  const [view, setView] = useState<ViewMode>(initialRoute.view);
  const [themeMode, setThemeMode] = useState<ThemeMode>(getInitialThemeMode);
  const [query, setQuery] = useState('');
  const [selectedCard, setSelectedCard] = useState<CreditCardRecord | null>(initialRoute.card);
  const [directoryFilter, setDirectoryFilter] = useState<DirectoryFilter>('all');
  const [selectedBank, setSelectedBank] = useState<string>('all');
  const [collapsedBanks, setCollapsedBanks] = useState<Set<string>>(() => new Set());
  const [wallet, setWallet] = useState<CreditCardRecord[]>(initialWallet);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [updatingAll, setUpdatingAll] = useState<{ current: number; total: number } | null>(null);
  const [updateAllSummary, setUpdateAllSummary] = useState<string | null>(null);
  const [refreshingCardId, setRefreshingCardId] = useState<string | null>(null);
  const cancelUpdateAllRef = useRef(false);
  const cardOriginRef = useRef<ViewMode>('lookup');

  const [syncAvailable, setSyncAvailable] = useState(false);
  const [syncUser, setSyncUser] = useState<SyncUser | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncReadyRef = useRef(false);
  const lastSyncedPayloadRef = useRef<string | null>(null);
  const localDirtyBeforeSyncRef = useRef(false);
  const lastSeenWalletRef = useRef(wallet);
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  const syncUserRef = useRef(syncUser);
  syncUserRef.current = syncUser;
  const scrollPositionsRef = useRef<Map<string, number>>(new Map());
  const currentRouteUrlRef = useRef<string>(
    buildRouteUrl(initialRoute.view, initialRoute.card?.id ?? null),
  );
  const pendingScrollRef = useRef<number | null>(null);

  function saveScrollPosition(url: string) {
    const map = scrollPositionsRef.current;
    map.delete(url);
    map.set(url, window.scrollY);
    if (map.size > 20) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
  }

  function navigateTo(
    nextView: ViewMode,
    nextCard: CreditCardRecord | null,
    replace = false,
    restoreScroll = false,
  ) {
    const nextUrl = buildRouteUrl(nextView, nextCard?.id ?? null);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    const state: HistoryRouteState = {
      view: nextView,
      cardId: nextCard?.id ?? null,
      liveCard: nextCard?.verificationType === 'live_web' ? nextCard : null,
    };
    if (replace) {
      window.history.replaceState(state, '', nextUrl);
      currentRouteUrlRef.current = nextUrl;
    } else if (currentUrl !== nextUrl) {
      saveScrollPosition(currentUrl);
      pendingScrollRef.current = restoreScroll
        ? (scrollPositionsRef.current.get(nextUrl) ?? 0)
        : 0;
      window.history.pushState(state, '', nextUrl);
      currentRouteUrlRef.current = nextUrl;
    }
    setView(nextView);
    setSelectedCard(nextCard);
  }

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = themeMode === 'dark' || (themeMode === 'auto' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      const color = dark ? '#151513' : '#FFFFFF';
      document.querySelectorAll('meta[name="theme-color"]').forEach((el) => {
        el.setAttribute('content', color);
      });
    };
    apply();
    try {
      if (themeMode === 'auto') {
        window.localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
      }
    } catch {
      // Ignore storage errors.
    }
    if (themeMode !== 'auto') return;
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themeMode]);

  useEffect(() => {
    const prevRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const initialUrl = buildRouteUrl(initialRoute.view, initialRoute.card?.id ?? null);
    currentRouteUrlRef.current = initialUrl;
    window.history.replaceState(
      {
        view: initialRoute.view,
        cardId: initialRoute.card?.id ?? null,
        liveCard: initialRoute.card?.verificationType === 'live_web' ? initialRoute.card : null,
      } satisfies HistoryRouteState,
      '',
      initialUrl,
    );

    function handlePopState() {
      saveScrollPosition(currentRouteUrlRef.current);
      const next = readLocationRoute(walletRef.current);
      const nextUrl = buildRouteUrl(next.view, next.card?.id ?? null);
      currentRouteUrlRef.current = nextUrl;
      pendingScrollRef.current = scrollPositionsRef.current.get(nextUrl) ?? 0;
      setView(next.view);
      setSelectedCard(next.card);
      setLiveNotice(null);
    }

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.history.scrollRestoration = prevRestoration;
    };
  }, [initialRoute]);

  useEffect(() => {
    const target = pendingScrollRef.current;
    if (target === null) return;
    pendingScrollRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      window.scrollTo(0, target);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [view, selectedCard?.id]);

  useEffect(() => {
    saveWalletCards(wallet);
  }, [wallet]);

  useEffect(() => {
    const cardId = new URLSearchParams(window.location.search).get('card');
    if (cardId && !selectedCard) {
      const match = resolveCardById(cardId, wallet);
      if (match) setSelectedCard(match);
    }
  }, [wallet, selectedCard]);

  useEffect(() => {
    let active = true;
    (async () => {
      const me = await fetchAuthMe();
      if (!active) return;
      setSyncAvailable(me.available);
      if (!me.user) {
        syncReadyRef.current = true;
        return;
      }
      setSyncUser(me.user);
      setSyncStatus('syncing');
      const remote = await fetchRemoteWallet();
      if (!active) return;
      if (remote.cards) {
        if (localDirtyBeforeSyncRef.current) {
          // User edited cards while startup sync was still loading — keep & push their changes.
          syncReadyRef.current = true;
          const payload = JSON.stringify(walletRef.current);
          lastSyncedPayloadRef.current = null;
          const saved = await saveRemoteWallet(walletRef.current);
          if (!active) return;
          if (saved.error) {
            setSyncStatus('error');
            setSyncError(saved.error);
          } else {
            lastSyncedPayloadRef.current = payload;
            setSyncStatus('synced');
          }
        } else {
          // Remote is authoritative for an existing signed-in session (never resurrect deleted cards from stale localStorage).
          const authoritative = syncWalletWithCurated(remote.cards, CURATED_CARDS);
          const dedupedRemote = authoritative.length < remote.cards.length;
          lastSyncedPayloadRef.current = dedupedRemote
            ? JSON.stringify(remote.cards)
            : JSON.stringify(authoritative);
          syncReadyRef.current = true;
          setWallet(authoritative);
          setSyncStatus('synced');
        }
      } else {
        syncReadyRef.current = true;
        setSyncStatus('error');
        setSyncError(remote.error || 'Could not load synced cards.');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const walletChanged = wallet !== lastSeenWalletRef.current;
    if (walletChanged) {
      lastSeenWalletRef.current = wallet;
    }
    if (!syncReadyRef.current) {
      if (walletChanged) localDirtyBeforeSyncRef.current = true;
      return;
    }
    if (!syncUser) return;
    const payload = JSON.stringify(wallet);
    if (payload === lastSyncedPayloadRef.current) return;
    setSyncStatus('syncing');
    setSyncError(null);
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const saved = await saveRemoteWallet(wallet);
      if (cancelled) return;
      if (saved.error) {
        setSyncStatus('error');
        setSyncError(saved.error);
      } else {
        lastSyncedPayloadRef.current = payload;
        setSyncStatus('synced');
      }
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [wallet, syncUser]);

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return;
      if (!syncUserRef.current || !syncReadyRef.current) return;
      const currentPayload = JSON.stringify(walletRef.current);
      if (lastSyncedPayloadRef.current !== null && currentPayload !== lastSyncedPayloadRef.current) {
        return; // Don't clobber an in-flight local edit.
      }
      fetchRemoteWallet().then((remote) => {
        if (!remote.cards || !syncUserRef.current) return;
        const latestLocal = JSON.stringify(walletRef.current);
        if (lastSyncedPayloadRef.current !== null && latestLocal !== lastSyncedPayloadRef.current) {
          return;
        }
        const authoritative = syncWalletWithCurated(remote.cards, CURATED_CARDS);
        const nextPayload = JSON.stringify(authoritative);
        if (nextPayload !== latestLocal) {
          lastSyncedPayloadRef.current = nextPayload;
          setWallet(authoritative);
        }
      });
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  const walletIds = useMemo(() => new Set(wallet.map((c) => c.id)), [wallet]);
  const suggestions = useMemo(() => searchCards(CURATED_CARDS, query, 8), [query]);

  const directoryCounts = useMemo(
    () => ({
      all: CURATED_CARDS.length,
      railway: CURATED_CARDS.filter((c) => c.railway.available).length,
      international: CURATED_CARDS.filter((c) => c.internationalAirport.available).length,
      no_spend: CURATED_CARDS.filter(isSpendFreeLoungeCard).length,
    }),
    [],
  );

  const directoryFilters: Array<{ id: DirectoryFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: directoryCounts.all },
    { id: 'railway', label: 'Railway', count: directoryCounts.railway },
    { id: 'international', label: 'International', count: directoryCounts.international },
    { id: 'no_spend', label: 'No spend', count: directoryCounts.no_spend },
  ];

  const directoryCards = useMemo(() => {
    switch (directoryFilter) {
      case 'railway':
        return CURATED_CARDS.filter((c) => c.railway.available);
      case 'international':
        return CURATED_CARDS.filter((c) => c.internationalAirport.available);
      case 'no_spend':
        return CURATED_CARDS.filter(isSpendFreeLoungeCard);
      default:
        return CURATED_CARDS;
    }
  }, [directoryFilter]);

  const groupedByBank = useMemo(() => {
    const map = new Map<string, CreditCardRecord[]>();
    for (const card of directoryCards) {
      const list = map.get(card.bank) ?? [];
      list.push(card);
      map.set(card.bank, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => sortBanks(a, b));
  }, [directoryCards]);

  const visibleBankGroups = useMemo(() => {
    if (selectedBank === 'all') return groupedByBank;
    return groupedByBank.filter(([bank]) => bank === selectedBank);
  }, [groupedByBank, selectedBank]);

  function toggleBankCollapse(bank: string) {
    setCollapsedBanks((prev) => {
      const next = new Set(prev);
      if (next.has(bank)) next.delete(bank);
      else next.add(bank);
      return next;
    });
  }

  const allVisibleCollapsed =
    visibleBankGroups.length > 0 &&
    visibleBankGroups.every(([bank]) => collapsedBanks.has(bank));

  function handleSelectCard(card: CreditCardRecord) {
    cardOriginRef.current = view;
    setLiveNotice(null);
    navigateTo('lookup', card);
  }

  function handleToggleWallet(card: CreditCardRecord) {
    setWallet((prev) => {
      const exists = prev.some((c) => c.id === card.id);
      if (exists) return prev.filter((c) => c.id !== card.id);
      return [card, ...prev];
    });
  }

  async function handleConnect(username: string, password?: string) {
    const res = await connectUsername(username, password);
    if (res.error || !res.user) {
      return { needsPassword: res.needsPassword, error: res.error || 'Could not sign in.' };
    }

    const serverAuthoritative = syncWalletWithCurated(res.cards ?? [], CURATED_CARDS);
    const { merged, localHadNewCards } = mergeWallets(serverAuthoritative, walletRef.current);
    const shouldPush = localHadNewCards || (serverAuthoritative.length === 0 && merged.length > 0);
    lastSyncedPayloadRef.current = shouldPush ? null : JSON.stringify(merged);
    syncReadyRef.current = true;
    setSyncUser(res.user);
    setWallet(merged);
    if (shouldPush) {
      setSyncStatus('syncing');
      const saved = await saveRemoteWallet(merged);
      if (saved.error) {
        setSyncStatus('error');
        setSyncError(saved.error);
      } else {
        lastSyncedPayloadRef.current = JSON.stringify(merged);
        setSyncStatus('synced');
      }
    } else {
      setSyncStatus('synced');
      setSyncError(null);
    }
    return {};
  }

  async function handleDisconnect() {
    await logoutSync();
    setSyncUser(null);
    setSyncStatus('idle');
    setSyncError(null);
    lastSyncedPayloadRef.current = null;
  }

  async function handleSetPassword(password: string) {
    const res = await setAccountPassword(password);
    if (res.error || !res.user) {
      return { error: res.error || 'Could not set password.' };
    }
    setSyncUser(res.user);
    return {};
  }

  function mergeRefreshedCard(
    existing: CreditCardRecord,
    incoming: CreditCardRecord,
  ): CreditCardRecord {
    return {
      ...incoming,
      id: existing.id,
      bank: existing.bank && existing.bank !== 'Web lookup' ? existing.bank : incoming.bank,
      name: existing.bank && existing.bank !== 'Web lookup' ? existing.name : incoming.name,
      network: incoming.network.length > 0 ? incoming.network : existing.network,
      aliases: existing.aliases,
      status: existing.status ?? incoming.status,
      annualFeeInr:
        typeof incoming.annualFeeInr === 'number' ? incoming.annualFeeInr : existing.annualFeeInr,
      annualFeeNote: incoming.annualFeeNote ?? existing.annualFeeNote,
    };
  }

  async function handleLiveLookup(cardName: string, bypassCache = false, preserveCardId?: string) {
    setLiveLoading(true);
    setLiveNotice(null);
    const result = await runLiveLookup(cardName, { bypassCache });
    setLiveLoading(false);

    if (result.card) {
      const existing = preserveCardId
        ? walletRef.current.find((c) => c.id === preserveCardId) ??
          CURATED_CARDS.find((c) => c.id === preserveCardId)
        : undefined;
      const updatedCard = existing ? mergeRefreshedCard(existing, result.card) : result.card;
      setWallet((prev) => prev.map((c) => (c.id === updatedCard.id ? updatedCard : c)));
      navigateTo('lookup', updatedCard);
      return;
    }

    setLiveNotice(result.error || 'Could not retrieve live rules for that card.');
  }

  async function handleUpdateAll() {
    const snapshot = [...walletRef.current];
    if (snapshot.length === 0 || updatingAll) return;

    cancelUpdateAllRef.current = false;
    setUpdateAllSummary(null);
    setUpdatingAll({ current: 0, total: snapshot.length });

    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < snapshot.length; i += 1) {
      if (cancelUpdateAllRef.current) break;
      const target = snapshot[i];
      setUpdatingAll({ current: i + 1, total: snapshot.length });

      const queryName =
        target.bank && target.bank !== 'Web lookup'
          ? `${target.bank} ${target.name}`
          : target.name;
      const res = await runLiveLookup(queryName, { bypassCache: true });

      if (res.card) {
        const refreshed = mergeRefreshedCard(target, res.card);
        setWallet((prev) => prev.map((c) => (c.id === target.id ? refreshed : c)));
        succeeded += 1;
      } else {
        failed += 1;
      }
    }

    const stopped = cancelUpdateAllRef.current;
    setUpdatingAll(null);
    if (stopped) {
      setUpdateAllSummary(`Stopped · updated ${succeeded}`);
    } else if (failed > 0) {
      setUpdateAllSummary(`Updated ${succeeded} · ${failed} failed`);
    } else {
      setUpdateAllSummary(`Updated ${succeeded} / ${snapshot.length}`);
    }
  }

  function handleCancelUpdateAll() {
    cancelUpdateAllRef.current = true;
  }

  function handleAddCard(card: CreditCardRecord) {
    setWallet((prev) => {
      const targetKey = cardDedupeKey(card);
      if (prev.some((c) => c.id === card.id || cardDedupeKey(c) === targetKey)) return prev;
      return [card, ...prev];
    });
  }

  function handleRestoreCard(card: CreditCardRecord, index: number) {
    setWallet((prev) => {
      if (prev.some((c) => c.id === card.id)) return prev;
      const next = [...prev];
      next.splice(Math.min(Math.max(index, 0), next.length), 0, card);
      return next;
    });
  }

  async function handleRefreshWalletCard(target: CreditCardRecord): Promise<{ error?: string }> {
    setRefreshingCardId(target.id);
    const queryName =
      target.bank && target.bank !== 'Web lookup'
        ? `${target.bank} ${target.name}`
        : target.name;
    const res = await runLiveLookup(queryName, { bypassCache: true });
    setRefreshingCardId(null);

    if (res.card) {
      const refreshed = mergeRefreshedCard(target, res.card);
      setWallet((prev) => prev.map((c) => (c.id === target.id ? refreshed : c)));
      return {};
    }

    return { error: res.error || 'Refresh failed.' };
  }

  async function handleAddLiveCard(
    cardName: string,
  ): Promise<{ card?: CreditCardRecord; error?: string }> {
    const res = await runLiveLookup(cardName, { bypassCache: false });
    if (res.card) {
      handleAddCard(res.card);
      return { card: res.card };
    }
    return { error: res.error || 'Could not find that card online.' };
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto max-w-5xl px-3.5 sm:px-6">
          <div className="flex h-12 items-center justify-between gap-2 sm:h-13">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setLiveNotice(null);
                navigateTo('wallet', null);
              }}
              className="inline-flex shrink-0 items-center gap-2 text-base font-semibold tracking-tight text-ink"
            >
              <Ticket className="h-5 w-5 text-ink" strokeWidth={2} aria-hidden="true" />
              <span>LoungeCheck</span>
            </button>

            <button
              type="button"
              onClick={() => setThemeMode((prev) => nextThemeMode(prev))}
              aria-label={`Theme: ${themeMode} (click to switch to ${nextThemeMode(themeMode)})`}
              title={
                themeMode === 'auto'
                  ? 'Auto (system) — click for Light'
                  : themeMode === 'light'
                    ? 'Light — click for Dark'
                    : 'Dark — click for Auto'
              }
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas/70 text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              {themeMode === 'auto' ? (
                <Monitor className="h-3.5 w-3.5" strokeWidth={1.8} />
              ) : themeMode === 'light' ? (
                <Sun className="h-3.5 w-3.5" strokeWidth={1.8} />
              ) : (
                <Moon className="h-3.5 w-3.5" strokeWidth={1.8} />
              )}
            </button>
          </div>

          <nav
            aria-label="Primary"
            className="flex items-center gap-5 border-t border-line/60 text-xs sm:text-[13px]"
          >
            <button
              type="button"
              onClick={() => navigateTo('wallet', null)}
              className={`relative inline-flex items-center gap-1.5 py-2.5 font-medium transition-colors tabular-nums ${
                view === 'wallet'
                  ? 'text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span>My Cards</span>
              <span className="font-mono text-[11px] text-ink-subtle">({wallet.length})</span>
              {view === 'wallet' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-ink" />
              )}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('lookup', null)}
              className={`relative inline-flex items-center gap-1.5 py-2.5 font-medium transition-colors ${
                view === 'lookup'
                  ? 'text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span>Lookup</span>
              <span className="font-mono text-[11px] text-ink-subtle">({CURATED_CARDS.length})</span>
              {view === 'lookup' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-ink" />
              )}
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-3.5 py-5 sm:px-6 sm:py-8">
        {view === 'lookup' ? (
          <div className="space-y-4 sm:space-y-5">
            {!selectedCard && (
              <div className="flex flex-col gap-0.5 sm:gap-1">
                <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  Lounge &amp; spend lookup
                </h1>
                <p className="hidden text-xs text-ink-muted tabular-nums sm:block">
                  {CURATED_CARDS.length} Indian credit cards · {ISSUER_COUNT} issuers · Live web fallback
                </p>
              </div>
            )}

            <SearchBar
              query={query}
              onQueryChange={setQuery}
              suggestions={suggestions}
              onSelectCard={handleSelectCard}
              onLiveLookup={(name) => handleLiveLookup(name, false)}
              liveLoading={liveLoading}
            />

            {liveNotice && (
              <div
                role="status"
                className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
              >
                <span>{liveNotice}</span>
                <button
                  type="button"
                  onClick={() => setLiveNotice(null)}
                  aria-label="Dismiss notice"
                  className="-mr-1 -my-0.5 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                </button>
              </div>
            )}

            {selectedCard ? (
              <CardDetail
                card={selectedCard}
                inWallet={walletIds.has(selectedCard.id)}
                onToggleWallet={handleToggleWallet}
                onReverifyLive={(name) => handleLiveLookup(name, true, selectedCard.id)}
                liveLoading={liveLoading}
                backLabel={cardOriginRef.current === 'wallet' ? 'Back to My Cards' : 'All cards'}
                onClose={() =>
                  navigateTo(cardOriginRef.current === 'wallet' ? 'wallet' : 'lookup', null, false, true)
                }
              />
            ) : (
              <section className="space-y-4">
                {/* Category + Bank filter controls */}
                <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5 shadow-card sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="no-scrollbar -mx-3.5 flex items-center gap-1 overflow-x-auto px-3.5 sm:mx-0 sm:flex-wrap sm:gap-1.5 sm:overflow-visible sm:px-0">
                      {directoryFilters.map((item) => {
                        const active = directoryFilter === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setDirectoryFilter(item.id);
                              setSelectedBank('all');
                            }}
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors tabular-nums ${
                              active
                                ? 'bg-ink text-surface'
                                : 'text-ink-muted hover:bg-surface-tint hover:text-ink'
                            }`}
                          >
                            <span>{item.label}</span>
                            <span className={active ? 'text-surface/70' : 'text-ink-subtle'}>
                              {item.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {(directoryFilter !== 'all' || selectedBank !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setDirectoryFilter('all');
                            setSelectedBank('all');
                          }}
                          className="rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-surface-tint hover:text-ink"
                        >
                          Reset
                        </button>
                      )}
                      {visibleBankGroups.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (allVisibleCollapsed) {
                              setCollapsedBanks(new Set());
                            } else {
                              setCollapsedBanks(new Set(visibleBankGroups.map(([bank]) => bank)));
                            }
                          }}
                          className="rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-surface-tint hover:text-ink"
                        >
                          {allVisibleCollapsed ? 'Expand all' : 'Collapse all'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Bank quick-filter chips */}
                  <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-line/70 pt-2.5 sm:flex-wrap sm:overflow-visible">
                    <button
                      type="button"
                      onClick={() => setSelectedBank('all')}
                      className={`shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors tabular-nums ${
                        selectedBank === 'all'
                          ? 'border-ink bg-surface-tint text-ink'
                          : 'border-line bg-canvas text-ink-muted hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      All banks ({directoryCards.length})
                    </button>
                    {groupedByBank.map(([bank, list]) => {
                      const active = selectedBank === bank;
                      return (
                        <button
                          key={bank}
                          type="button"
                          onClick={() => setSelectedBank(active ? 'all' : bank)}
                          className={`shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors tabular-nums ${
                            active
                              ? 'border-ink bg-surface-tint text-ink'
                              : 'border-line bg-canvas text-ink-muted hover:border-line-strong hover:text-ink'
                          }`}
                        >
                          {bank.replace(' Small Finance Bank', '').replace(' Mahindra Bank', '')}{' '}
                          <span className="text-ink-subtle">{list.length}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Bank-wise grouped card sections */}
                <div className="space-y-3">
                  {visibleBankGroups.map(([bank, cards]) => {
                    const isCollapsed = collapsedBanks.has(bank) && selectedBank === 'all';
                    return (
                      <div
                        key={bank}
                        className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
                      >
                        <button
                          type="button"
                          onClick={() => toggleBankCollapse(bank)}
                          aria-expanded={!isCollapsed}
                          className="flex w-full items-center justify-between gap-3 bg-canvas/60 px-4 py-3 text-left transition-colors hover:bg-surface-tint/60 sm:px-5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <IssuerMark bank={bank} size="sm" />
                            <span className="truncate text-sm font-semibold text-ink">
                              {bank}
                            </span>
                            <span className="rounded-[5px] border border-line bg-surface px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.04em] text-ink-muted tabular-nums">
                              {cards.length} {cards.length === 1 ? 'card' : 'cards'}
                            </span>
                          </div>
                          {selectedBank === 'all' && (
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 text-ink-subtle transition-transform ${
                                isCollapsed ? '-rotate-90' : ''
                              }`}
                              strokeWidth={1.8}
                            />
                          )}
                        </button>

                        {!isCollapsed && (
                          <div className="divide-y divide-line/80 border-t border-dashed border-line-strong/80">
                            {cards.map((card) => {
                              const isSaved = walletIds.has(card.id);
                              const fee = formatCompactFee(card.annualFeeInr);
                              return (
                                <div
                                  key={card.id}
                                  className="flex items-center gap-2 px-4 py-3 transition-colors hover:bg-canvas/70 sm:px-5"
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleSelectCard(card)}
                                    className="flex min-w-0 flex-1 flex-col gap-2 text-left sm:grid sm:grid-cols-[1fr_72px_108px_210px] sm:items-center sm:gap-3"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                        <span className="text-sm font-medium text-ink">
                                          {card.name}
                                        </span>
                                        {card.network.length > 0 && (
                                          <span className="text-[11px] text-ink-subtle">
                                            {card.network.join(' / ')}
                                          </span>
                                        )}
                                        {fee && (
                                          <span className="text-[11px] text-ink-muted tabular-nums sm:hidden">
                                            · {fee === 'Free' ? 'LTF' : `${fee}/yr`}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="hidden text-right font-mono text-[11px] tabular-nums sm:block">
                                      {fee ? (
                                        <span
                                          className={
                                            fee === 'Free'
                                              ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                              : 'text-ink-muted'
                                          }
                                        >
                                          {fee}
                                        </span>
                                      ) : (
                                        <span className="text-ink-subtle">—</span>
                                      )}
                                    </div>
                                    <div className="hidden sm:block">
                                      <AccessChips card={card} />
                                    </div>
                                    <div className="flex items-center justify-between gap-2 sm:justify-end">
                                      <div className="sm:hidden">
                                        <AccessChips card={card} />
                                      </div>
                                      <SpendPill
                                        card={card}
                                        scope={
                                          directoryFilter === 'railway' ||
                                          directoryFilter === 'international'
                                            ? directoryFilter
                                            : 'all'
                                        }
                                      />
                                    </div>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleWallet(card)}
                                    aria-label={isSaved ? `Remove ${card.name} from My Cards` : `Add ${card.name} to My Cards`}
                                    title={isSaved ? 'Saved — click to remove' : 'Add to My Cards'}
                                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                                      isSaved
                                        ? 'border-ink bg-ink text-surface hover:bg-ink/90'
                                        : 'border-line bg-surface text-ink-muted hover:border-ink hover:text-ink'
                                    }`}
                                  >
                                    {isSaved ? (
                                      <Check className="h-3.5 w-3.5" strokeWidth={2} />
                                    ) : (
                                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                                    )}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        ) : (
          <WalletCompare
            cards={wallet}
            onAddCard={handleAddCard}
            onRemoveCard={(id) => setWallet((prev) => prev.filter((c) => c.id !== id))}
            onRestoreCard={handleRestoreCard}
            onSelectCard={handleSelectCard}
            onGoToLookup={() => navigateTo('lookup', null)}
            onRefreshCard={handleRefreshWalletCard}
            onAddLiveCard={handleAddLiveCard}
            onUpdateAll={handleUpdateAll}
            onCancelUpdateAll={handleCancelUpdateAll}
            updatingAll={updatingAll}
            updateAllSummary={updateAllSummary}
            refreshingCardId={refreshingCardId}
            syncAvailable={syncAvailable}
            syncUser={syncUser}
            syncStatus={syncStatus}
            syncError={syncError}
            onConnect={handleConnect}
            onDisconnect={handleDisconnect}
            onSetPassword={handleSetPassword}
          />
        )}
      </main>

      <footer className="border-t border-line bg-surface/60">
        <div className="mx-auto max-w-5xl px-3.5 py-4 text-[11px] text-ink-subtle sm:px-6 sm:text-xs">
          Issuer terms change frequently. Always confirm eligibility against the linked bank page before travel.
        </div>
      </footer>
    </div>
  );
}
