import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Cloud,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { CURATED_CARDS } from '../data/cards';
import type { CreditCardRecord } from '../types/card';
import type { SyncUser } from '../lib/sync';
import {
  formatCompactFee,
  formatCompactVisits,
  formatDate,
  formatInr,
  getScopedAccessList,
  isSpendFreeLoungeCard,
  searchCards,
  type SpendScope,
} from '../lib/search';
import { AccessChips, IssuerMark, SpendPill } from './CardParts';

type WalletFilter = 'all' | 'domestic' | 'international' | 'railway' | 'no_spend';
type WalletSort = 'bank' | 'spend_asc' | 'fee_asc' | 'name' | 'added';
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface WalletCompareProps {
  cards: CreditCardRecord[];
  onAddCard: (card: CreditCardRecord) => void;
  onRemoveCard: (id: string) => void;
  onRestoreCard: (card: CreditCardRecord, index: number) => void;
  onSelectCard: (card: CreditCardRecord) => void;
  onGoToLookup: () => void;
  onRefreshCard: (card: CreditCardRecord) => Promise<{ error?: string }>;
  onAddLiveCard: (cardName: string) => Promise<{ card?: CreditCardRecord; error?: string }>;
  onUpdateAll: () => void;
  onCancelUpdateAll: () => void;
  updatingAll: { current: number; total: number } | null;
  updateAllSummary: string | null;
  refreshingCardId: string | null;
  syncAvailable: boolean;
  syncUser: SyncUser | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  onConnect: (username: string, password?: string) => Promise<{ needsPassword?: boolean; error?: string }>;
  onDisconnect: () => void;
  onSetPassword: (password: string) => Promise<{ error?: string }>;
}

function getMinSpendForSort(card: CreditCardRecord, scope: SpendScope): number {
  const active = getScopedAccessList(card, scope);
  if (active.length === 0) return Number.POSITIVE_INFINITY;
  const amounts = active.map((a) =>
    a.spendCondition?.required && typeof a.spendCondition.amountInr === 'number'
      ? a.spendCondition.amountInr
      : 0,
  );
  return Math.min(...amounts);
}

export function WalletCompare({
  cards,
  onAddCard,
  onRemoveCard,
  onRestoreCard,
  onSelectCard,
  onGoToLookup,
  onRefreshCard,
  onAddLiveCard,
  onUpdateAll,
  onCancelUpdateAll,
  updatingAll,
  updateAllSummary,
  refreshingCardId,
  syncAvailable,
  syncUser,
  syncStatus,
  syncError,
  onConnect,
  onDisconnect,
  onSetPassword,
}: WalletCompareProps) {
  const [filter, setFilter] = useState<WalletFilter>('all');
  const [sortBy, setSortBy] = useState<WalletSort>('bank');
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);

  // Quick-add search state
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [addingLive, setAddingLive] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);

  // Row refresh error feedback
  const [rowNotice, setRowNotice] = useState<string | null>(null);

  // Undo remove toast state
  const [removedToast, setRemovedToast] = useState<{
    card: CreditCardRecord;
    index: number;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Sync form state
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPasswordField, setShowPasswordField] = useState(false);
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [settingPassword, setSettingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (addOpen) {
      addInputRef.current?.focus();
    }
  }, [addOpen]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const walletIds = useMemo(() => new Set(cards.map((c) => c.id)), [cards]);

  const quickResults = useMemo(
    () => searchCards(CURATED_CARDS, addQuery, 6),
    [addQuery],
  );

  const counts = useMemo(
    () => ({
      all: cards.length,
      domestic: cards.filter((c) => c.domesticAirport?.available).length,
      international: cards.filter((c) => c.internationalAirport?.available).length,
      railway: cards.filter((c) => c.railway?.available).length,
      no_spend: cards.filter(isSpendFreeLoungeCard).length,
    }),
    [cards],
  );

  const filters: Array<{ id: WalletFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'domestic', label: 'Domestic', count: counts.domestic },
    { id: 'international', label: 'International', count: counts.international },
    { id: 'railway', label: 'Railway', count: counts.railway },
    { id: 'no_spend', label: 'No spend', count: counts.no_spend },
  ];

  const activeScope: SpendScope =
    filter === 'domestic' || filter === 'international' || filter === 'railway'
      ? filter
      : 'all';

  const displayed = useMemo(() => {
    let list: CreditCardRecord[];
    switch (filter) {
      case 'domestic':
        list = cards.filter((c) => c.domesticAirport?.available);
        break;
      case 'international':
        list = cards.filter((c) => c.internationalAirport?.available);
        break;
      case 'railway':
        list = cards.filter((c) => c.railway?.available);
        break;
      case 'no_spend':
        list = cards.filter(isSpendFreeLoungeCard);
        break;
      default:
        list = [...cards];
    }

    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortBy === 'bank') {
      return [...list].sort(
        (a, b) => a.bank.localeCompare(b.bank) || a.name.localeCompare(b.name),
      );
    }
    if (sortBy === 'spend_asc') {
      return [...list].sort(
        (a, b) =>
          getMinSpendForSort(a, activeScope) - getMinSpendForSort(b, activeScope) ||
          a.bank.localeCompare(b.bank) ||
          a.name.localeCompare(b.name),
      );
    }
    if (sortBy === 'fee_asc') {
      return [...list].sort(
        (a, b) =>
          (typeof a.annualFeeInr === 'number' ? a.annualFeeInr : Number.POSITIVE_INFINITY) -
            (typeof b.annualFeeInr === 'number' ? b.annualFeeInr : Number.POSITIVE_INFINITY) ||
          a.bank.localeCompare(b.bank) ||
          a.name.localeCompare(b.name),
      );
    }
    return list;
  }, [cards, filter, sortBy, activeScope]);

  const totalAnnualFee = useMemo(
    () =>
      cards.reduce(
        (sum, c) => sum + (typeof c.annualFeeInr === 'number' ? c.annualFeeInr : 0),
        0,
      ),
    [cards],
  );

  function handleRemoveWithUndo(card: CreditCardRecord) {
    const index = cards.findIndex((c) => c.id === card.id);
    onRemoveCard(card.id);
    setRemovedToast({ card, index: index === -1 ? 0 : index });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setRemovedToast(null);
    }, 6000);
  }

  function handleUndoRemove() {
    if (!removedToast) return;
    onRestoreCard(removedToast.card, removedToast.index);
    setRemovedToast(null);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
  }

  async function handleQuickAddLive() {
    const trimmed = addQuery.trim();
    if (trimmed.length < 2) return;
    setAddingLive(true);
    setAddError(null);
    const res = await onAddLiveCard(trimmed);
    setAddingLive(false);
    if (res.error) {
      setAddError(res.error);
      return;
    }
    setAddQuery('');
    setAddOpen(false);
  }

  async function handleRowRefresh(card: CreditCardRecord) {
    setRowNotice(null);
    const res = await onRefreshCard(card);
    if (res.error) {
      setRowNotice(`Couldn't refresh ${card.name}: ${res.error}`);
    }
  }

  async function handleConnectSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleaned = usernameInput.trim().toLowerCase();
    if (cleaned.length < 3) {
      setConnectError('Username must be at least 3 characters.');
      return;
    }
    setConnectBusy(true);
    setConnectError(null);
    const result = await onConnect(cleaned, passwordInput || undefined);
    setConnectBusy(false);
    if (result.needsPassword) setShowPasswordField(true);
    if (result.error) {
      setConnectError(result.error);
      return;
    }
    setUsernameInput('');
    setPasswordInput('');
    setShowPasswordField(false);
    setSyncPanelOpen(false);
  }

  async function handleSavePassword(event: React.FormEvent) {
    event.preventDefault();
    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters.');
      return;
    }
    setPasswordBusy(true);
    setPasswordError(null);
    const result = await onSetPassword(newPassword);
    setPasswordBusy(false);
    if (result.error) {
      setPasswordError(result.error);
      return;
    }
    setNewPassword('');
    setSettingPassword(false);
  }

  function toggleStatFilter(next: WalletFilter) {
    setFilter((curr) => (curr === next && next !== 'all' ? 'all' : next));
  }

  const statTiles: Array<{ id: WalletFilter; label: string; value: number }> = [
    { id: 'all', label: 'Saved', value: counts.all },
    { id: 'domestic', label: 'DOM', value: counts.domestic },
    { id: 'international', label: 'INTL', value: counts.international },
    { id: 'railway', label: 'RAIL', value: counts.railway },
    { id: 'no_spend', label: 'No spend', value: counts.no_spend },
  ];

  const quickAddBlock = (
    <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card sm:p-4">
      <div className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-subtle"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        <input
          ref={addInputRef}
          type="text"
          value={addQuery}
          onChange={(e) => {
            setAddQuery(e.target.value);
            setAddError(null);
          }}
          placeholder="Search any card to add (e.g. Kiwi, Regalia Gold, Coral)"
          className="w-full rounded-lg border border-line bg-canvas py-2.5 pl-9 pr-9 text-base text-ink placeholder:text-ink-subtle focus:border-ink focus:bg-surface focus:outline-none sm:text-sm"
        />
        {cards.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setAddOpen(false);
              setAddQuery('');
              setAddError(null);
            }}
            aria-label="Close quick add"
            className="absolute right-2 rounded-md p-1 text-ink-subtle hover:bg-surface-tint hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        )}
      </div>

      {addError && (
        <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          {addError}
        </p>
      )}

      {(addQuery.trim().length > 0 || cards.length === 0) && (
        <div className="mt-2.5 divide-y divide-line/80 overflow-hidden rounded-lg border border-line/80 bg-surface">
          {quickResults.map((card) => {
            const saved = walletIds.has(card.id);
            return (
              <div
                key={card.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-canvas/70"
              >
                <button
                  type="button"
                  onClick={() => onSelectCard(card)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <IssuerMark bank={card.bank} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-ink">{card.name}</div>
                    <div className="truncate text-xs text-ink-muted">{card.bank}</div>
                  </div>
                </button>
                <div className="hidden shrink-0 sm:block">
                  <AccessChips card={card} />
                </div>
                <button
                  type="button"
                  onClick={() => (saved ? handleRemoveWithUndo(card) : onAddCard(card))}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    saved
                      ? 'border-line bg-surface-tint text-ink-muted hover:border-ink hover:text-ink'
                      : 'border-ink bg-ink text-surface hover:bg-ink/90'
                  }`}
                >
                  {saved ? (
                    <>
                      <Check className="h-3 w-3" strokeWidth={2} />
                      <span>Added</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-3 w-3" strokeWidth={2} />
                      <span>Add</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}

          {addQuery.trim().length >= 2 && (
            <button
              type="button"
              disabled={addingLive}
              onClick={handleQuickAddLive}
              className="flex w-full items-center justify-between gap-2 bg-canvas/60 px-3 py-2.5 text-left text-xs text-ink-muted transition-colors hover:bg-surface-tint hover:text-ink disabled:opacity-60"
            >
              <span className="inline-flex items-center gap-2">
                <Globe className="h-3.5 w-3.5 shrink-0 text-ink-subtle" strokeWidth={1.75} />
                <span>
                  {addingLive
                    ? `Searching web for "${addQuery.trim()}"…`
                    : `Search web & add "${addQuery.trim()}"`}
                </span>
              </span>
              <span className="font-medium text-ink">Add</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <section className="space-y-4 sm:space-y-5">
      {/* Header row with compact actions & sync status */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">My Cards</h1>
          <p className="mt-0.5 hidden text-xs text-ink-muted tabular-nums sm:block">
            {cards.length === 0
              ? 'Save cards to compare lounge access and spend conditions.'
              : `${cards.length} saved${totalAnnualFee > 0 ? ` · ${formatInr(totalAnnualFee)}/yr total fees` : ''} · tap any card for details`}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {syncAvailable && (
            <button
              type="button"
              onClick={() => setSyncPanelOpen((v) => !v)}
              aria-label={syncUser ? `Synced as ${syncUser.username}` : 'Sync devices'}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink shadow-card transition-colors hover:border-line-strong sm:px-3"
            >
              {syncUser ? (
                <>
                  {syncUser.hasPassword ? (
                    <Lock className="h-3 w-3 text-emerald-700 dark:text-emerald-400" strokeWidth={2} />
                  ) : (
                    <Unlock className="h-3 w-3 text-ink-subtle" strokeWidth={1.8} />
                  )}
                  <span className="max-w-[84px] truncate sm:max-w-none">@{syncUser.username}</span>
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      syncStatus === 'error'
                        ? 'bg-amber-500'
                        : syncStatus === 'synced'
                          ? 'bg-emerald-500'
                          : 'bg-ink-subtle'
                    }`}
                    aria-hidden="true"
                  />
                </>
              ) : (
                <>
                  <Cloud className="h-3.5 w-3.5 text-ink-subtle" strokeWidth={1.8} />
                  <span>Sync</span>
                </>
              )}
            </button>
          )}

          {cards.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAddOpen((v) => !v);
                setAddError(null);
              }}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors sm:px-3 ${
                addOpen
                  ? 'border-line bg-surface-tint text-ink'
                  : 'border-ink bg-ink text-surface hover:bg-ink/90'
              }`}
            >
              {addOpen ? (
                <>
                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Close</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Add</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Expandable Sync panel */}
      {syncAvailable && syncPanelOpen && (
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card sm:p-4">
          {syncUser ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                    {syncUser.hasPassword ? (
                      <Lock className="h-3 w-3 text-emerald-700 dark:text-emerald-400" strokeWidth={2} />
                    ) : (
                      <Unlock className="h-3 w-3 text-ink-subtle" strokeWidth={1.8} />
                    )}
                    <span>@{syncUser.username}</span>
                  </span>
                  <span
                    className={
                      syncStatus === 'error'
                        ? 'text-amber-700 dark:text-amber-400'
                        : syncStatus === 'synced'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-ink-subtle'
                    }
                  >
                    {syncStatus === 'syncing'
                      ? 'Syncing…'
                      : syncStatus === 'synced'
                        ? 'Synced to cloud'
                        : syncStatus === 'error'
                          ? syncError || 'Sync failed'
                          : 'Connected'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  {!syncUser.hasPassword && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettingPassword((v) => !v);
                        setPasswordError(null);
                      }}
                      className="text-ink-muted underline decoration-line underline-offset-4 hover:text-ink hover:decoration-ink"
                    >
                      Set password
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onDisconnect();
                      setSyncPanelOpen(false);
                    }}
                    className="font-medium text-ink-muted hover:text-ink"
                  >
                    Sign out
                  </button>
                </div>
              </div>

              {settingPassword && !syncUser.hasPassword && (
                <form
                  onSubmit={handleSavePassword}
                  className="flex flex-wrap items-center gap-2 border-t border-line/70 pt-3"
                >
                  <label htmlFor="new-sync-password" className="sr-only">
                    New password
                  </label>
                  <input
                    id="new-sync-password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    autoComplete="new-password"
                    className="w-48 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-base text-ink placeholder:text-ink-subtle focus:border-ink focus:bg-surface focus:outline-none sm:text-xs"
                  />
                  <button
                    type="submit"
                    disabled={passwordBusy}
                    className="rounded-lg border border-ink bg-ink px-3 py-1.5 text-xs font-medium text-surface disabled:opacity-50"
                  >
                    {passwordBusy ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingPassword(false);
                      setNewPassword('');
                      setPasswordError(null);
                    }}
                    className="px-2 py-1.5 text-xs text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  {passwordError && (
                    <span className="text-xs text-amber-700 dark:text-amber-400">
                      {passwordError}
                    </span>
                  )}
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleConnectSubmit} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-ink-muted">
                  Enter a username (optional password) to sync across devices:
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="sync-username" className="sr-only">
                  Username
                </label>
                <input
                  id="sync-username"
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="username"
                  autoComplete="username"
                  className="w-40 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-base text-ink placeholder:text-ink-subtle focus:border-ink focus:bg-surface focus:outline-none sm:text-xs"
                />
                {showPasswordField ? (
                  <>
                    <label htmlFor="sync-password" className="sr-only">
                      Password (optional)
                    </label>
                    <input
                      id="sync-password"
                      type="password"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="password (optional)"
                      autoComplete="current-password"
                      className="w-40 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-base text-ink placeholder:text-ink-subtle focus:border-ink focus:bg-surface focus:outline-none sm:text-xs"
                    />
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowPasswordField(true)}
                    className="px-1.5 py-1.5 text-xs text-ink-muted hover:text-ink"
                  >
                    + Password
                  </button>
                )}
                <button
                  type="submit"
                  disabled={connectBusy}
                  className="rounded-lg border border-ink bg-ink px-3.5 py-1.5 text-xs font-medium text-surface transition hover:bg-ink/90 disabled:opacity-50"
                >
                  {connectBusy ? 'Opening…' : 'Connect'}
                </button>
              </div>
              {connectError && (
                <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
                  {connectError}
                </p>
              )}
            </form>
          )}
        </div>
      )}

      {/* Inline quick-add drawer when wallet already has cards */}
      {cards.length > 0 && addOpen && quickAddBlock}

      {/* Interactive summary tiles (desktop only — filter strip covers mobile cleanly) */}
      {cards.length > 0 && (
        <div className="hidden grid-cols-5 gap-3 sm:grid">
          {statTiles.map((stat) => {
            const active = filter === stat.id;
            return (
              <button
                key={stat.id}
                type="button"
                onClick={() => toggleStatFilter(stat.id)}
                className={`rounded-xl border px-4 py-3 text-left transition-all shadow-card ${
                  active
                    ? 'border-ink bg-surface ring-1 ring-ink/10'
                    : 'border-line bg-surface hover:border-line-strong'
                }`}
              >
                <div className="font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-ink-muted">
                  {stat.label}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
                  {stat.value}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {rowNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <span>{rowNotice}</span>
          <button
            type="button"
            onClick={() => setRowNotice(null)}
            aria-label="Dismiss notice"
            className="-mr-1 -my-0.5 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        </div>
      )}

      {cards.length === 0 ? (
        <div className="space-y-4">
          {quickAddBlock}
          <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-8 text-center sm:flex-row sm:text-left">
            <div>
              <p className="text-sm font-medium text-ink">Browse all {CURATED_CARDS.length} Indian cards</p>
              <p className="mt-0.5 text-xs text-ink-muted">
                Grouped bank-wise with airport, railway, and spend rules.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToLookup}
              className="shrink-0 rounded-lg border border-line bg-surface px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-ink"
            >
              Open Lookup
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {/* Filter + Sort + Update all toolbar */}
          <div className="flex flex-col gap-2.5 border-b border-line px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 sm:py-3">
            <div className="no-scrollbar -mx-3.5 flex items-center gap-1 overflow-x-auto px-3.5 sm:mx-0 sm:flex-wrap sm:gap-1.5 sm:overflow-visible sm:px-0">
              {filters.map((item) => {
                const active = filter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFilter(item.id)}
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

            <div className="flex items-center justify-between gap-2 text-xs tabular-nums sm:justify-end">
              <label htmlFor="wallet-sort" className="sr-only">
                Sort cards
              </label>
              <select
                id="wallet-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as WalletSort)}
                className="h-8 rounded-lg border border-line bg-surface px-2 text-base text-ink focus:border-ink focus:outline-none sm:text-xs"
              >
                <option value="bank">By bank</option>
                <option value="spend_asc">Lowest spend</option>
                <option value="fee_asc">Lowest fee</option>
                <option value="name">Name (A–Z)</option>
                <option value="added">Recently added</option>
              </select>

              <div className="flex items-center gap-2">
                {updatingAll ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-ink-muted">
                      <RefreshCw className="h-3 w-3 animate-spin" strokeWidth={1.8} />
                      <span>
                        {updatingAll.current}/{updatingAll.total}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={onCancelUpdateAll}
                      className="h-8 rounded-lg border border-line px-2.5 text-xs font-medium text-ink-muted hover:border-ink hover:text-ink"
                    >
                      Stop
                    </button>
                  </>
                ) : (
                  <>
                    {updateAllSummary && (
                      <span className="hidden text-ink-muted sm:inline">{updateAllSummary}</span>
                    )}
                    <button
                      type="button"
                      onClick={onUpdateAll}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink"
                    >
                      <RefreshCw className="h-3 w-3 text-ink-subtle" strokeWidth={1.8} />
                      <span>Update all</span>
                    </button>
                  </>
                )}
              </div>
            </div>
            {updateAllSummary && !updatingAll && (
              <p className="text-[11px] text-ink-muted sm:hidden">{updateAllSummary}</p>
            )}
          </div>

          {displayed.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm text-ink-muted">No saved cards match this filter.</p>
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="mt-3 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:border-ink"
              >
                Show all {cards.length}
              </button>
            </div>
          ) : (
            <>
              {/* Desktop table — fixed aligned columns with subtle bank-group dividers */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full table-fixed border-collapse text-left text-sm">
                  <colgroup>
                    <col className="w-[31%]" />
                    <col className="w-[11%]" />
                    <col className="w-[11%]" />
                    <col className="w-[10%]" />
                    <col className="w-[18%]" />
                    <col className="w-[11%]" />
                    <col className="w-[8%]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-dashed border-line-strong/80 bg-canvas/60 font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-ink-subtle">
                      <th className="py-2.5 pl-5 pr-3 font-medium">Card</th>
                      <th className="py-2.5 px-2 font-medium">DOM</th>
                      <th className="py-2.5 px-2 font-medium">INTL</th>
                      <th className="py-2.5 px-2 font-medium">RAIL</th>
                      <th className="py-2.5 px-2 font-medium">
                        {activeScope === 'all'
                          ? 'Gate'
                          : activeScope === 'domestic'
                            ? 'DOM gate'
                            : activeScope === 'international'
                              ? 'INTL gate'
                              : 'RAIL gate'}
                      </th>
                      <th className="py-2.5 px-2 font-medium">Verified</th>
                      <th className="py-2.5 pl-2 pr-5 text-right font-medium">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayed.map((card, idx) => {
                      const isRowRefreshing = refreshingCardId === card.id;
                      const fee = formatCompactFee(card.annualFeeInr);
                      const isLive = card.verificationType === 'live_web';
                      const isNewBank =
                        sortBy === 'bank' && idx > 0 && displayed[idx - 1].bank !== card.bank;
                      const rowBorderClass =
                        idx === 0
                          ? ''
                          : isNewBank
                            ? 'border-t border-line-strong'
                            : 'border-t border-line/60';
                      return (
                        <tr
                          key={card.id}
                          className={`group transition-colors hover:bg-canvas/50 ${rowBorderClass}`}
                        >
                          <td className="py-3 pl-5 pr-3">
                            <button
                              type="button"
                              onClick={() => onSelectCard(card)}
                              className="flex w-full min-w-0 items-center gap-2.5 text-left"
                            >
                              <IssuerMark bank={card.bank} size="sm" />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1 font-medium text-ink group-hover:underline underline-offset-4">
                                  <span className="truncate">{card.name}</span>
                                  <ChevronRight
                                    className="h-3.5 w-3.5 shrink-0 text-ink-subtle opacity-0 transition-opacity group-hover:opacity-100"
                                    strokeWidth={1.8}
                                  />
                                </div>
                                <div className="truncate text-[11px] text-ink-muted tabular-nums">
                                  {card.bank}
                                  {fee && (
                                    <span className="text-ink-subtle">
                                      {' · '}
                                      {fee === 'Free' ? 'LTF' : `${fee}/yr`}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          </td>
                          <td
                            title={card.domesticAirport?.visitsLabel}
                            className={`truncate py-3 px-2 font-mono text-[11px] font-medium uppercase tabular-nums ${card.domesticAirport?.available ? 'text-ink' : 'text-ink-subtle'}`}
                          >
                            {card.domesticAirport?.available
                              ? formatCompactVisits(card.domesticAirport.visitsLabel)
                              : '—'}
                          </td>
                          <td
                            title={card.internationalAirport?.visitsLabel}
                            className={`truncate py-3 px-2 font-mono text-[11px] font-medium uppercase tabular-nums ${card.internationalAirport?.available ? 'text-ink' : 'text-ink-subtle'}`}
                          >
                            {card.internationalAirport?.available
                              ? formatCompactVisits(card.internationalAirport.visitsLabel)
                              : '—'}
                          </td>
                          <td
                            title={card.railway?.visitsLabel}
                            className={`truncate py-3 px-2 font-mono text-[11px] font-medium uppercase tabular-nums ${card.railway?.available ? 'text-ink' : 'text-ink-subtle'}`}
                          >
                            {card.railway?.available
                              ? formatCompactVisits(card.railway.visitsLabel)
                              : '—'}
                          </td>
                          <td className="py-3 px-2">
                            <SpendPill card={card} scope={activeScope} compact />
                          </td>
                          <td
                            title={isLive ? 'Live web verified' : 'Curated baseline'}
                            className="truncate py-3 px-2 text-[11px] text-ink-muted tabular-nums"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${isLive ? 'bg-sky-500' : 'bg-emerald-500'}`}
                                aria-hidden="true"
                              />
                              <span>{formatDate(card.lastVerified)}</span>
                            </span>
                          </td>
                          <td className="py-3 pl-2 pr-5 text-right">
                            <div className="inline-flex items-center gap-0.5 transition-opacity md:opacity-50 md:group-hover:opacity-100 md:focus-within:opacity-100">
                              <button
                                type="button"
                                disabled={isRowRefreshing || Boolean(updatingAll)}
                                onClick={() => handleRowRefresh(card)}
                                aria-label={`Re-verify ${card.name}`}
                                title="Re-verify live"
                                className="rounded-md p-1.5 text-ink-subtle transition-colors hover:bg-surface-tint hover:text-ink disabled:opacity-40"
                              >
                                <RefreshCw
                                  className={`h-3.5 w-3.5 ${isRowRefreshing ? 'animate-spin' : ''}`}
                                  strokeWidth={1.75}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveWithUndo(card)}
                                aria-label={`Remove ${card.name}`}
                                title="Remove"
                                className="rounded-md p-1.5 text-ink-subtle transition-colors hover:bg-surface-tint hover:text-ink"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile list — uniform cards with subtle bank-group dividers */}
              <div className="md:hidden">
                {displayed.map((card, idx) => {
                  const isRowRefreshing = refreshingCardId === card.id;
                  const fee = formatCompactFee(card.annualFeeInr);
                  const isLive = card.verificationType === 'live_web';
                  const isNewBank =
                    sortBy === 'bank' && idx > 0 && displayed[idx - 1].bank !== card.bank;
                  const rowBorderClass =
                    idx === 0
                      ? ''
                      : isNewBank
                        ? 'border-t border-line-strong'
                        : 'border-t border-line/60';
                  return (
                    <div key={card.id} className={`px-4 py-3 ${rowBorderClass}`}>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectCard(card)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <IssuerMark bank={card.bank} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-ink">{card.name}</div>
                            <div className="truncate text-[11px] text-ink-muted tabular-nums">
                              {card.bank}
                              {fee && (
                                <span className="text-ink-subtle">
                                  {' · '}
                                  {fee === 'Free' ? 'LTF' : `${fee}/yr`}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center">
                          <button
                            type="button"
                            disabled={isRowRefreshing || Boolean(updatingAll)}
                            onClick={() => handleRowRefresh(card)}
                            aria-label={`Re-verify ${card.name}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-subtle hover:bg-surface-tint hover:text-ink disabled:opacity-40"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${isRowRefreshing ? 'animate-spin' : ''}`}
                              strokeWidth={1.75}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveWithUndo(card)}
                            aria-label={`Remove ${card.name}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-subtle hover:bg-surface-tint hover:text-ink"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectCard(card)}
                        className="mt-2.5 grid w-full grid-cols-3 gap-2 border-t border-dashed border-line pt-2.5 text-left font-mono text-[11px] tabular-nums"
                      >
                        <div>
                          <div className="text-[9.5px] tracking-[0.06em] text-ink-subtle">DOM</div>
                          <div
                            className={`mt-0.5 truncate font-medium uppercase ${card.domesticAirport?.available ? 'text-ink' : 'text-ink-subtle'}`}
                          >
                            {card.domesticAirport?.available
                              ? formatCompactVisits(card.domesticAirport.visitsLabel)
                              : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] tracking-[0.06em] text-ink-subtle">INTL</div>
                          <div
                            className={`mt-0.5 truncate font-medium uppercase ${card.internationalAirport?.available ? 'text-ink' : 'text-ink-subtle'}`}
                          >
                            {card.internationalAirport?.available
                              ? formatCompactVisits(card.internationalAirport.visitsLabel)
                              : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] tracking-[0.06em] text-ink-subtle">RAIL</div>
                          <div
                            className={`mt-0.5 truncate font-medium uppercase ${card.railway?.available ? 'text-ink' : 'text-ink-subtle'}`}
                          >
                            {card.railway?.available
                              ? formatCompactVisits(card.railway.visitsLabel)
                              : '—'}
                          </div>
                        </div>
                      </button>

                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                        <SpendPill card={card} scope={activeScope} compact />
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-ink-subtle">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${isLive ? 'bg-sky-500' : 'bg-emerald-500'}`}
                            aria-hidden="true"
                          />
                          <span>{formatDate(card.lastVerified)}</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Undo remove toast */}
      {removedToast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-line bg-ink px-4 py-2.5 text-xs text-surface shadow-popover"
        >
          <span>Removed {removedToast.card.name}</span>
          <button
            type="button"
            onClick={handleUndoRemove}
            className="font-semibold underline underline-offset-4 hover:opacity-80"
          >
            Undo
          </button>
        </div>
      )}
    </section>
  );
}
