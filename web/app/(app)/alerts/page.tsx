'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import ClearFilters from '@/components/ClearFilters';
import DateFilter, { NO_DATES } from '@/components/DateFilter';
import Icon from '@/components/Icon';
import { categoryOptions } from '@/components/QuickAdd';
import Loading from '@/components/Loader';
import Select, { toOptions, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { dateTime, day, money, num } from '@/lib/format';
import { useSession } from '@/lib/session';

const KINDS = [['', 'All'], ['higher', 'Price went up'], ['lower', 'Price went down'], ['changed', 'Corrected']] as const;

export default function AlertsPage() {
  const { can, refreshAlerts } = useSession();
  const { data: meta } = useApi('/meta');
  const [kind, setKind] = useKept('alerts.kind', '');
  const NONE = { category: '', material: '', supplier: '', by: '' };
  const [f, setF] = useKept('alerts.f', NONE);
  const [cleared, setCleared] = useState(0);
  const [dates, setDates] = useKept('alerts.dates', NO_DATES);
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  // What was new when the page opened stays marked while you look at it.
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const run = useRef(0);
  const query = new URLSearchParams([['kind', kind], ...Object.entries(f), ['from', dates.from], ['to', dates.to]].filter(([, v]) => v)).toString();
  async function load(offset = 0) {
    const id = ++run.current;
    try {
      const next = await api(`/alerts?${query}&offset=${offset}`);
      if (id !== run.current) return;
      setD((o: any) => (offset ? { ...next, items: [...o.items, ...next.items] } : next));
      setFresh((o) => new Set([...o, ...next.items.filter((a: any) => a.unread).map((a: any) => a.key)]));
      setError('');
      if (next.counts.unread) await api('/alerts/seen', { body: { at: next.now } }).then(refreshAlerts);
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    }
  }
  useEffect(() => { if (can.alerts) void load(); }, [query]);
  if (!can.alerts) return <Alert>You don't have permission to see alerts.</Alert>;
  const count = (k: string) => (d ? (k ? d.counts[k] : d.counts.higher + d.counts.lower + d.counts.changed) : 0);
  let lastDay = '';
  return (
    <div className="narrow">
      <div className="head"><h1>Alerts</h1>{fresh.size > 0 && <span className="tag new">{fresh.size} new</span>}</div>
      <div className="chips" role="group" aria-label="Kind of alert">{KINDS.map(([k, l]) => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{l} <span>{num(count(k))}</span></button>)}</div>
      <div className="row filters">
        {([['category', 'Category', 'All categories', categoryOptions(meta?.categories)], ['material', 'Product', 'All products', toOptions(meta?.materials)], ['supplier', 'Supplier', 'All suppliers', toOptions(meta?.suppliers)], ['by', 'Entered by', 'Everyone', toOptions(meta?.people)]] as const).map(([k, label, empty, options]) => (
          <Select key={k} label={label} empty={empty} value={f[k]} onChange={(x) => setF({ ...f, [k]: x })} options={within(options, d?.facets[k], f[k])} />
        ))}
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[kind, ...Object.values(f), dates.from || dates.to].filter(Boolean).length} onClear={() => { setKind(''); setF(NONE); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </div>
      <Alert>{error}</Alert>
      {!d ? <Loading rows /> : !d.items.length && <section className="card empty"><Icon name="bell" size={36} /><p>{query ? 'No alerts match these filters.' : 'Nothing yet. You will see price changes and corrected transactions here.'}</p></section>}
      <ul className="feed">{d?.items.map((a: any) => {
        const date = dateTime(a.at).split(',')[0];
        const heading = date !== lastDay && (lastDay = date);
        return <li key={a.key}>{heading && <h2 className="feed-day">{heading}</h2>}<Item a={a} fresh={fresh.has(a.key)} /></li>;
      })}</ul>
      {d?.more && <div className="actions"><button className="btn" onClick={() => load(d.items.length)}>Show older alerts</button></div>}
    </div>
  );
}

function Item({ a, fresh }: { a: any; fresh: boolean }) {
  const up = a.kind === 'higher', changed = a.kind === 'changed';
  const diff = a.price - a.previous;
  const pct = Math.max(0.1, Math.abs((diff / a.previous) * 100)).toFixed(1);
  // Straight to the original row and its sub-entry.
  const href = changed ? `/entries/${a.entry_id}?adj=${a.seq}` : `/products/${a.material_id}`;
  return (
    <article className={`card alert-card ${a.kind} ${fresh ? 'fresh' : ''}`}>
      <span className="alert-icon"><Icon name={changed ? 'undo' : up ? 'up' : 'down'} /></span>
      <div className="alert-body">
        <h3><Link className="cover" href={href}>{changed ? `${a.user_name} corrected #${a.serial}, ${a.name}` : `${a.name} costs ${up ? 'more' : 'less'}`}</Link>{fresh && <span className="dot-new" title="New"><span className="sr">New</span></span>}</h3>
        {changed ? (
          <p>{[a.qty ? `${a.qty > 0 ? '+' : ''}${num(a.qty)} ${a.unit}` : '', a.type !== 'use' && a.amount ? `${a.amount > 0 ? '+' : ''}${money(a.amount)}` : ''].filter(Boolean).join(' and ').replaceAll('-', '−')}. “{a.reason}”</p>
        ) : (
          <><p className="price-line"><s>{money(a.previous)}</s> → <b>{money(a.price)}</b> per {a.unit} <span className={`tag ${up ? 'b' : 'g'}`}>{up ? '▲' : '▼'} {pct}%</span></p>
            <p className="muted small">{Math.round(Math.abs(diff) * a.qty) > 0 && <>{money(Math.round(Math.abs(diff) * a.qty))} {up ? 'more' : 'less'} for {num(a.qty)} {a.unit}. </>}Bought {day(a.day)} by {a.user_name}, <Link href={`/entries/${a.entry_id}`}>#{a.serial}</Link></p></>
        )}
      </div>
      {!changed && a.trend.length > 1 && <Spark values={a.trend} up={up} />}
    </article>
  );
}

/** The last few prices, ending with this one. */
function Spark({ values, up }: { values: number[]; up: boolean }) {
  const lo = Math.min(...values), hi = Math.max(...values), W = 96, H = 36;
  const pts = values.map((v, i) => [5 + (i * (W - 10)) / (values.length - 1), H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12)]);
  const end = pts.at(-1)!;
  return <svg className={`spark ${up ? 'bad' : 'good'}`} width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Last ${values.length} prices, from ${money(values[0])} to ${money(values.at(-1)!)}`}><polyline points={pts.map((p) => p.join()).join(' ')} /><circle cx={end[0]} cy={end[1]} r={4} /></svg>;
}
