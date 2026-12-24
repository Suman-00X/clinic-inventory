'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import DateFilter, { NO_DATES } from '@/components/DateFilter';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { day, money, num } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function AlertsPage() {
  const { can } = useSession();
  const { data: meta } = useApi('/meta');
  const [change, setChange] = useState('');
  const [material, setMaterial] = useState('');
  const [dates, setDates] = useState(NO_DATES);
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const run = useRef(0);
  const query = new URLSearchParams([['change', change], ['material', material], ['from', dates.from], ['to', dates.to]].filter(([, v]) => v)).toString();
  async function load(offset = 0) {
    const id = ++run.current;
    try {
      const next = await api(`/alerts?${query}&offset=${offset}`);
      if (id !== run.current) return;
      setD((o: any) => (offset ? { ...next, items: [...o.items, ...next.items] } : next));
      setError('');
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    }
  }
  useEffect(() => { void load(); }, [query]);
  if (!can.alerts) return <Alert>You don't have permission to see price alerts.</Alert>;
  return (
    <>
      <div className="head"><h1>Price alerts</h1></div>
      <p className="muted">Every time a product was bought for more or less per unit than the time before.</p>
      <div className="row filters">
        <select aria-label="Change" value={change} onChange={(e) => setChange(e.target.value)}><option value="">Higher and lower</option><option value="higher">Higher price only</option><option value="lower">Lower price only</option></select>
        <select aria-label="Product" value={material} onChange={(e) => setMaterial(e.target.value)}><option value="">All products</option>{meta?.materials.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <DateFilter value={dates} onChange={setDates} />
      </div>
      <Alert>{error}</Alert>
      <div className="card table-wrap">
        {!d ? <p className="muted">Loading…</p> : !d.items.length ? <p className="muted">No price changes{query ? ' match these filters' : ' yet'}.</p> : (
          <table>
            <thead><tr><th>Product</th><th className="hide-s">Bought</th><th className="hide-s">Supplier</th><th className="r hide-s">Before</th><th className="r">Now</th><th className="r">Change</th></tr></thead>
            <tbody>{d.items.map((a: any) => {
              const up = a.price > a.previous;
              return (
                <tr key={a.id}>
                  <td><Link href={`/products/${a.material_id}`}>{a.material}</Link><div className="show-s small muted"><Link href={`/entries/${a.id}`}>{day(a.day)}</Link> · {num(a.qty)} {a.unit}</div></td>
                  <td className="hide-s"><Link href={`/entries/${a.id}`}>{day(a.day)}</Link><div className="small muted">{num(a.qty)} {a.unit}</div></td>
                  <td className="hide-s"><Link href={`/entries?supplier=${a.supplier_id}`}>{a.supplier}</Link></td>
                  <td className="r hide-s">{money(a.previous)}</td><td className="r"><b>{money(a.price)}</b><div className="show-s small muted">was {money(a.previous)}</div></td>
                  <td className="r"><span className={`tag ${up ? 'b' : 'g'}`}>{up ? '▲' : '▼'} {Math.max(0.1, Math.abs(((a.price - a.previous) / a.previous) * 100)).toFixed(1)}%</span></td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        {d?.more && <div className="actions"><button className="btn" onClick={() => load(d.items.length)}>Load more</button></div>}
      </div>
    </>
  );
}
