'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { PriceChart } from '@/components/charts';
import { EntryButtons } from '@/components/InventoryTabs';
import Loading from '@/components/Loader';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { day, money, num } from '@/lib/format';

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error } = useApi(`/products/${id}`);
  // An expense such as rent has no stock or unit price: its transactions say it all.
  const expense = data && !data.product.unit;
  useEffect(() => { if (expense) router.replace(`/entries?material=${id}`); }, [expense]);
  if (!data || expense) return error ? <Alert>{error}</Alert> : <Loading />;
  const { product: p, history } = data;
  const prices = history.map((h: any) => h.price);
  const last = history.at(-1);
  return (
    <>
      <p><Link href="/stock">‹ Inventory</Link></p>
      <div className="head">
        <div><Link className="small tap" href={`/entries?category=${p.category_id}`}>{p.category}</Link><h1>{p.name}</h1></div>
        <EntryButtons product={id} />
      </div>
      <div className="kpis">
        <Link className="card kpi" href="/stock"><span className="muted">In stock</span><strong>{num(p.on_hand)} {p.unit}</strong><span className="muted small">Added − taken out</span></Link>
        <Link className="card kpi" href={`/entries?material=${id}&type=purchase`}><span className="muted">Added in total</span><strong>{num(p.added)}</strong><span className="muted small">{history.length} {history.length === 1 ? 'purchase' : 'purchases'}</span></Link>
        <Link className="card kpi" href={`/entries?material=${id}&type=use`}><span className="muted">Taken out in total</span><strong>{num(p.used)}</strong><span className="muted small">Including wastage</span></Link>
        <div className="card kpi"><span className="muted">Last price per {p.unit}</span><strong>{last ? money(last.price) : 'None'}</strong>{last && <span className="muted small">Lowest {money(Math.min(...prices))} · highest {money(Math.max(...prices))}</span>}</div>
      </div>
      <section className="card"><h2>Price and quantity of each purchase</h2>
        {history.length ? <PriceChart data={history} unit={p.unit} /> : <p className="muted">Not bought yet.</p>}
      </section>
      {history.length > 0 && (
        <section className="card table-wrap"><h2>Purchases</h2>
          <table>
            <thead><tr><th>Date</th><th className="hide-s">Supplier</th><th className="r">Quantity</th><th className="r">Per {p.unit}</th><th className="r hide-s">Total</th></tr></thead>
            <tbody>{[...history].reverse().map((h: any) => (
              <tr key={h.id}>
                <td><Link href={`/entries/${h.id}`}>{day(h.day)}</Link><div className="show-s small"><Link href={`/entries?supplier=${h.supplier_id}`}>{h.supplier}</Link></div></td>
                <td className="hide-s"><Link href={`/entries?supplier=${h.supplier_id}`}>{h.supplier}</Link></td>
                <td className="r">{num(h.qty)}</td>
                <td className="r">{money(h.price)}{h.previous !== null && h.price !== h.previous && <div><span className={`tag ${h.price > h.previous ? 'b' : 'g'}`}>{h.price > h.previous ? '▲' : '▼'} {money(Math.abs(h.price - h.previous))}</span></div>}</td>
                <td className="r hide-s">{money(h.amount)}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
