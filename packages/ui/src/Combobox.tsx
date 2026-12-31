'use client';

import * as Popover from '@radix-ui/react-popover';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from './utils';

export interface ComboboxItem {
  value: string;
  label: string;
  description?: string;
}

export interface ComboboxProps {
  value: string;
  onChange: (value: string) => void;
  items: ComboboxItem[];
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  emptyLabel?: string;
  onValueCommit?: (value: string) => void;
}

/** The most options drawn at once. Typing narrows the rest. */
const MAX_VISIBLE = 200;

/** Items containing the text, with an exact match first so Enter picks what was typed. */
function matchingItems(items: ComboboxItem[], text: string): ComboboxItem[] {
  const q = text.trim().toLowerCase();
  if (!q) return items;
  const matches = items.filter((item) => item.label.toLowerCase().includes(q) || item.value.toLowerCase().includes(q));
  const isExact = (item: ComboboxItem) => item.value.toLowerCase() === q || item.label.toLowerCase() === q;
  return [...matches.filter(isExact), ...matches.filter((item) => !isExact(item))];
}

export function Combobox({
  value,
  onChange,
  items,
  placeholder = 'Select…',
  className,
  'aria-label': ariaLabel,
  emptyLabel = 'No matches',
  onValueCommit
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  // Until something is typed the whole list shows, so a filled-in field can still be browsed.
  const [searching, setSearching] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const justFocused = useRef(false);

  const visible = useMemo(() => {
    return (searching ? matchingItems(items, value) : items).slice(0, MAX_VISIBLE);
  }, [items, value, searching]);

  useEffect(() => {
    if (open) listRef.current?.children[highlighted]?.scrollIntoView({ block: 'nearest' });
  }, [open, highlighted]);

  function openList() {
    if (open) return;
    setSearching(false);
    // Start on the current choice, so Enter keeps it rather than picking the first item.
    setHighlighted(items.slice(0, MAX_VISIBLE).findIndex((item) => item.value === value));
    setOpen(true);
  }

  function selectItem(item: ComboboxItem) {
    onChange(item.value);
    onValueCommit?.(item.value);
    setOpen(false);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return openList();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setHighlighted((index) => Math.max(0, Math.min(index + step, visible.length - 1)));
    } else if (event.key === 'Enter') {
      if (open && visible[highlighted]) {
        event.preventDefault();
        selectItem(visible[highlighted]);
      } else {
        onValueCommit?.(value);
      }
    } else if (event.key === 'Escape' && open) {
      // Close the list only, not a dialog around it.
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <div className={cn('relative w-full text-sm', className)}>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel}
            aria-autocomplete="list"
            aria-activedescendant={open && visible[highlighted] ? `combobox-option-${highlighted}` : undefined}
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
              setSearching(true);
              setHighlighted(0);
              setOpen(true);
            }}
            onFocus={() => {
              justFocused.current = true;
              openList();
            }}
            onClick={(event) => {
              // The first click selects the text, so typing starts a new search.
              if (justFocused.current) event.currentTarget.select();
              justFocused.current = false;
              openList();
            }}
            onBlur={() => onValueCommit?.(value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            className={cn(
              'min-h-10 w-full rounded-md border border-neutral-300 bg-white pl-3 pr-9 text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-neutral-900 focus:ring-2 focus:ring-neutral-900/10 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:border-white dark:focus:ring-white/10'
            )}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400 dark:text-slate-500"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            // The field sits outside the list, but using it must not close the list.
            if (inputRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          className={cn('z-50 max-h-72 w-[var(--radix-popover-trigger-width)] overflow-y-auto rounded-md border border-neutral-200 bg-white p-1 shadow-lg dark:border-slate-800 dark:bg-slate-900')}
        >
          {visible.length === 0 ? (
            <div className="px-3 py-2 text-sm text-neutral-400 dark:text-slate-500">{emptyLabel}</div>
          ) : (
            <ul ref={listRef} role="listbox" aria-label={ariaLabel}>
              {visible.map((item, index) => (
                <li
                  key={item.value + index}
                  id={`combobox-option-${index}`}
                  role="option"
                  aria-selected={index === highlighted}
                  // Keep focus in the field, so choosing an item does not open the list again.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => selectItem(item)}
                  className={cn(
                    'flex cursor-pointer select-none items-center rounded-sm px-3 py-2 text-sm text-neutral-700 outline-none dark:text-slate-300',
                    index === highlighted && 'bg-neutral-100 text-neutral-900 dark:bg-slate-800 dark:text-white'
                  )}
                >
                  {item.label}
                  {item.description ? (
                    <span className="ml-auto pl-4 font-mono text-xs tabular-nums text-neutral-400 dark:text-slate-500">
                      {item.description}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}