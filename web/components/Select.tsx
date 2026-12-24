'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import Icon from './Icon';

export type Option = { value: string; label: string; note?: string; group?: string };
export const toOptions = (rows: any[] | undefined): Option[] => (rows ?? []).map((r) => ({ value: String(r.id), label: r.name }));

/** Keeps the choices that still match the other filters, and always the chosen one. */
export const within = (options: Option[], allowed: string[] | null | undefined, value = '') => (allowed ? options.filter((o) => o.value === value || allowed.includes(o.value)) : options);

/** The same rule for lists that are already on the page: values of rows that match all the other chosen filters. */
export function facets<T, K extends string>(rows: T[], dims: Record<K, (r: T) => string[]>, chosen: Record<K, string>) {
  const keys = Object.keys(dims) as K[];
  const fits = (r: T, k: K) => !chosen[k] || dims[k](r).includes(chosen[k]);
  return {
    rows: rows.filter((r) => keys.every((k) => fits(r, k))),
    allowed: Object.fromEntries(keys.map((k) => [k, [...new Set(rows.filter((r) => keys.every((o) => o === k || fits(r, o))).flatMap((r) => dims[k](r)))]])) as Record<K, string[]>,
  };
}

/** Puts an open popover next to its button, inside the screen. Phones show it as a sheet from the bottom instead (see CSS). */
export function place(pop: HTMLElement, button: HTMLElement, minWidth = 240) {
  const r = button.getBoundingClientRect();
  const width = Math.min(Math.max(r.width, minWidth), innerWidth - 16);
  const below = innerHeight - r.bottom - 12, above = r.top - 12;
  const up = below < 260 && above > below;
  Object.assign(pop.style, {
    width: `${width}px`, left: `${Math.max(8, Math.min(r.left, innerWidth - width - 8))}px`,
    top: up ? 'auto' : `${r.bottom + 4}px`, bottom: up ? `${innerHeight - r.top + 4}px` : 'auto', maxHeight: `${Math.min(380, up ? above : below)}px`,
  });
}

/** A dropdown with a search box. `onNew` adds a first choice for something that is missing. */
export default function Select({ value, onChange, options, label, placeholder = 'Choose…', empty, onNew, what = 'item', disabled, unselect }: {
  value: string; onChange: (v: string) => void; options: Option[]; label?: string; placeholder?: string;
  /** Text of the choice that means "no value", such as "All suppliers". */
  empty?: string; onNew?: () => void; what?: string; disabled?: boolean;
  /** Double-clicking the box, or choosing the same item again, clears it. */
  unselect?: boolean;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const chosen = options.find((o) => o.value === value);
  const words = q.trim().toLowerCase().split(/\s+/);
  const hits = options.filter((o) => words.every((w) => `${o.label} ${o.note ?? ''} ${o.group ?? ''}`.toLowerCase().includes(w)));
  const list: (Option & { isNew?: boolean })[] = [
    ...(onNew ? [{ value: '__new', label: `Add new ${what}`, isNew: true }] : []), ...(empty && !q ? [{ value: '', label: empty }] : []), ...hits,
  ];
  // Enter picks the first match while searching, not "Add new".
  const first = q && onNew && hits.length ? 1 : 0;

  function toggled(isOpen: boolean) {
    setOpen(isOpen);
    if (!isOpen) return;
    setQ('');
    setAt(Math.max(0, list.findIndex((o) => o.value === value)));
    // On touch screens the keyboard would hide the list, so it only opens when the search box is tapped.
    if (matchMedia('(pointer: fine)').matches) search.current?.focus();
    pop.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!pop.current?.contains(e.target as Node)) pop.current?.hidePopover(); };
    const resize = () => pop.current && button.current && place(pop.current, button.current);
    addEventListener('scroll', close, true);
    addEventListener('resize', resize);
    return () => { removeEventListener('scroll', close, true); removeEventListener('resize', resize); };
  }, [open]);

  function pick(o: Option & { isNew?: boolean }) {
    pop.current?.hidePopover();
    button.current?.focus();
    if (o.isNew) onNew!(); else onChange(unselect && o.value === value ? '' : o.value);
  }
  function key(e: KeyboardEvent) {
    const go = (n: number) => { e.preventDefault(); setAt(n); document.getElementById(`${id}-${n}`)?.scrollIntoView({ block: 'nearest' }); };
    if (e.key === 'ArrowDown') go(Math.min(at + 1, list.length - 1));
    else if (e.key === 'ArrowUp') go(Math.max(at - 1, 0));
    else if (e.key === 'Enter') { e.preventDefault(); if (list[at]) pick(list[at]); }
  }
  return (
    <div className="select">
      <button ref={button} type="button" className={`select-btn ${chosen ? '' : 'is-empty'} ${empty && value ? 'is-set' : ''}`} popoverTarget={`${id}-pop`} disabled={disabled}
        aria-label={label} aria-describedby={`${id}-value`} aria-haspopup="listbox" aria-expanded={open}
        onDoubleClick={() => { if (unselect && value) { pop.current?.hidePopover(); onChange(''); } }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); pop.current?.showPopover(); } }}>
        <span id={`${id}-value`}>{chosen?.label ?? empty ?? placeholder}</span><Icon name="chevron" size={16} />
      </button>
      {/* Clicks inside must not reach the surrounding label, which would press the button again. */}
      <div ref={pop} id={`${id}-pop`} popover="auto" className="pop" onClick={(e) => e.preventDefault()}
        onBeforeToggle={(e) => e.newState === 'open' && place(e.currentTarget, button.current!)} onToggle={(e) => e.target === e.currentTarget && toggled(e.newState === 'open')}>
        <div className="pop-search"><Icon name="search" size={16} />
          <input ref={search} type="search" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={list[at] ? `${id}-${at}` : undefined}
            aria-label={`Search ${label ?? what}`} placeholder="Search…" autoComplete="off" value={q} onKeyDown={key} onChange={(e) => { setQ(e.target.value); setAt(e.target.value && onNew ? 1 : 0); }} />
        </div>
        <div className="pop-list" role="listbox" id={`${id}-list`}>
          {open && list.map((o, i) => (
            <div key={`${o.value}-${i}`}>
              {o.group && o.group !== list[i - 1]?.group && <div className="pop-group">{o.group}</div>}
              <button type="button" role="option" tabIndex={-1} id={`${id}-${i}`} aria-selected={!o.isNew && o.value === value} className={`${i === Math.max(at, q ? first : 0) ? 'at' : ''} ${o.isNew ? 'is-new' : ''}`}
                onMouseMove={() => at !== i && setAt(i)} onClick={() => pick(o)}>
                {o.isNew && <Icon name="plus" size={16} />}<span>{o.label}{o.note && <small>{o.note}</small>}</span>{!o.isNew && o.value === value && <Icon name="check" size={16} />}
              </button>
            </div>
          ))}
          {open && !hits.length && <p className="muted small pop-none">{q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}</p>}
        </div>
      </div>
    </div>
  );
}
