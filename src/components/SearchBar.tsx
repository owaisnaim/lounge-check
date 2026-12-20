import { useEffect, useRef, useState } from 'react';
import { Globe, RefreshCw, Search, X } from 'lucide-react';
import type { CreditCardRecord } from '../types/card';
import { formatCompactFee } from '../lib/search';
import { AccessChips, IssuerMark, SpendPill } from './CardParts';

interface SearchBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  suggestions: CreditCardRecord[];
  onSelectCard: (card: CreditCardRecord) => void;
  onLiveLookup: (cardName: string) => void;
  liveLoading: boolean;
}

export function SearchBar({
  query,
  onQueryChange,
  suggestions,
  onSelectCard,
  onLiveLookup,
  liveLoading,
}: SearchBarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const trimmed = query.trim();
  const showDropdown = isOpen && trimmed.length > 0;
  const totalItems = suggestions.length + 1;

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed, suggestions.length]);

  useEffect(() => {
    if (!showDropdown) return;
    const el = listRef.current?.querySelector(`[data-option-index="${activeIndex}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, showDropdown]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleShortcut(event: KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const isTyping =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isTyping) return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleShortcut);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleShortcut);
    };
  }, []);

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!showDropdown && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      setIsOpen(true);
      return;
    }

    if (event.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }

    if (!showDropdown) {
      if (event.key === 'Enter' && trimmed.length >= 2) {
        if (suggestions[0]) {
          onSelectCard(suggestions[0]);
        } else {
          onLiveLookup(trimmed);
        }
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % totalItems);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + totalItems) % totalItems);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIndex < suggestions.length) {
        onSelectCard(suggestions[activeIndex]);
        setIsOpen(false);
      } else if (trimmed.length >= 2) {
        onLiveLookup(trimmed);
        setIsOpen(false);
      }
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor="card-search" className="sr-only">
        Search credit card name
      </label>
      <div className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-4 h-4 w-4 text-ink-subtle"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id="card-search"
          type="text"
          value={query}
          autoComplete="off"
          placeholder="Search card name or bank…"
          onChange={(e) => {
            onQueryChange(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          className="w-full rounded-xl border border-line bg-surface py-3.5 pl-11 pr-14 text-base text-ink shadow-card placeholder:text-ink-subtle transition focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/5 sm:text-sm"
        />
        {liveLoading ? (
          <RefreshCw
            className="pointer-events-none absolute right-3.5 h-4 w-4 animate-spin text-ink-subtle"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              onQueryChange('');
              setIsOpen(false);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-3 rounded-lg p-1.5 text-ink-subtle transition-colors hover:bg-surface-tint hover:text-ink focus:outline-none"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 hidden rounded-md border border-line bg-surface-tint px-1.5 py-0.5 text-[11px] font-medium text-ink-subtle sm:inline-flex"
          >
            /
          </kbd>
        )}
      </div>

      {showDropdown && (
        <div
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-2 max-h-[60vh] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface shadow-popover"
        >
          {suggestions.map((card, index) => {
            const isActive = index === activeIndex;
            const fee = formatCompactFee(card.annualFeeInr);
            return (
              <button
                key={card.id}
                type="button"
                role="option"
                data-option-index={index}
                aria-selected={isActive}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => {
                  onSelectCard(card);
                  setIsOpen(false);
                }}
                className={`flex w-full flex-col gap-1.5 border-b border-line/70 px-3.5 py-2.5 text-left transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
                  isActive ? 'bg-surface-tint' : 'bg-surface hover:bg-surface-tint'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <IssuerMark bank={card.bank} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-ink">{card.name}</div>
                    <div className="truncate text-[11px] text-ink-muted tabular-nums sm:hidden">
                      {card.bank}
                      {fee && <span className="text-ink-subtle"> · {fee === 'Free' ? 'LTF' : `${fee}/yr`}</span>}
                    </div>
                  </div>
                  <span className="hidden truncate text-xs text-ink-muted tabular-nums sm:inline">
                    {card.bank}
                    {fee && <span className="text-ink-subtle"> · {fee === 'Free' ? 'LTF' : `${fee}/yr`}</span>}
                  </span>
                </div>
                <div className="flex shrink-0 items-center justify-between gap-2 pl-[34px] sm:justify-end sm:gap-2.5 sm:pl-0">
                  <AccessChips card={card} />
                  <SpendPill card={card} />
                </div>
              </button>
            );
          })}

          <button
            type="button"
            data-option-index={suggestions.length}
            disabled={liveLoading || trimmed.length < 2}
            onMouseEnter={() => setActiveIndex(suggestions.length)}
            onClick={() => {
              onLiveLookup(trimmed);
              setIsOpen(false);
            }}
            className={`flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left text-xs transition-colors ${
              activeIndex === suggestions.length
                ? 'bg-surface-tint text-ink'
                : 'bg-canvas/70 text-ink-muted hover:bg-surface-tint hover:text-ink'
            } disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <span className="inline-flex items-center gap-2">
              {liveLoading ? (
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-ink-subtle" strokeWidth={1.8} />
              ) : (
                <Globe className="h-3.5 w-3.5 shrink-0 text-ink-subtle" strokeWidth={1.75} />
              )}
              <span>
                {liveLoading
                  ? `Searching web for "${trimmed}"…`
                  : suggestions.length === 0
                    ? `No local match — search web for "${trimmed}"`
                    : `Search web for latest rules on "${trimmed}"`}
              </span>
            </span>
            <span className="hidden rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-muted sm:inline">
              Enter
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
