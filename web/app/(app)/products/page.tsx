'use client';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import ClearFilters from '@/components/ClearFilters';
import Filters from '@/components/Filters';
import DeleteModal from '@/components/DeleteModal';
import Icon from '@/components/Icon';
import InventoryTabs from '@/components/InventoryTabs';
import QuickAdd, { categoryOptions, type Kind } from '@/components/QuickAdd';
import Loading from '@/components/Loader';
import Select, { facets, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { cash, num } from '@/lib/format';
import { useSession } from '@/lib/session';
import { Pager, SortBar, Th } from '@/components/Table';
import { paged, sorted, useTable, type Cols } from '@/lib/table';

const GOODS: Cols = { low: 'Low-stock level', price: 'Last price' };

export default function ProductsPage() {
  const { can } = useSession();
  const { data: meta, error, reload } = useApi('/meta');
  const [q, setQ] = useKept('products.q', '');
  const [cat, setCat] = useKept('products.cat', '');
  const [status, setStatus] = useKept('products.status', '');
  const [edit, setEdit] = useState<{ kind: Kind; record?: any } | null>(null);
  const [del, setDel] = useState<{ kind: 'category' | 'product'; row: any } | null>(null);
  const filter = [q, cat, status].join('|');
  const goods = useTable('goods', GOODS, 'name', filter);
  const other = useTable('other', {}, 'name', filter);
  if (!can.view) return <Alert>You don't have permission to see this list.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <Loading />;
  const Change = ({ kind, row }: { kind: 'category' | 'product'; row: any }) => can.lists && <><button className="link" aria-label={`Edit ${row.name}`} onClick={() => setEdit({ kind, record: row })}>Edit</button><button className="link bad" aria-label={`Delete ${row.name}`} onClick={() => setDel({ kind, row })}>Delete</button></>;
  const Add = ({ c }: { c: any }) => c.active && can.purchase && <button className="btn small add-btn" aria-label={`Add a product to ${c.name}`} onClick={() => setEdit({ kind: 'product', record: { category_id: c.id } })}><Icon name="plus" size={14} />Add</button>;
  const has = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const nameOf = (id: number) => meta.categories.find((c: any) => c.id === id)?.name ?? '';
  const { rows, allowed } = facets(meta.materials.filter((m: any) => has(m.name) || has(nameOf(m.category_id))), { category: (m: any) => [String(m.category_id)], status: (m: any) => [m.active ? 'on' : 'off'] }, { category: cat, status });
  const products = (c: any) => rows.filter((m: any) => m.category_id === c.id);
  // An empty category shows only while no filter asks for products.
  const shown = meta.categories.filter((c: any) => products(c).length || (!status && (!cat || String(c.id) === cat) && has(c.name)));
  return (
    <>
      <InventoryTabs>{can.purchase && <>
        <button className="btn" onClick={() => setEdit({ kind: 'category' })}><Icon name="plus" size={18} />New category</button>
        <button className="btn" onClick={() => setEdit({ kind: 'product' })}><Icon name="plus" size={18} />New product</button></>}
      </InventoryTabs>
      <Filters><input type="search" placeholder="Search categories and products" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select label="Category" empty="All categories" value={cat} onChange={setCat} options={within(categoryOptions(meta.categories), allowed.category, cat)} />
        <Select label="Status" empty="Active and inactive" value={status} onChange={setStatus} options={within([{ value: 'on', label: 'Active' }, { value: 'off', label: 'Inactive' }], allowed.status, status)} />
        <ClearFilters count={[q, cat, status].filter(Boolean).length} onClear={() => { setQ(''); setCat(''); setStatus(''); }} />
      </Filters>
      <Alert>{error}</Alert>
      {!shown.length && <p className="muted">Nothing matches these filters.</p>}
      <div className="two-tables">{[true, false].map((stocked) => {
        const t = stocked ? goods : other;
        // One line for each product, or for a category that has none, so that pages stay the same length.
        const lines: { c: any; m: any }[] = shown.filter((c: any) => c.stocked === stocked).flatMap((c: any) => {
          const list = sorted<any>(products(c), t, { name: (m) => m.name, low: (m) => m.min_stock || null, price: (m) => m.last_price });
          return list.length ? list.map((m) => ({ c, m })) : [{ c, m: null }];
        });
        return lines.length > 0 && (
          <section className="card table-wrap" key={String(stocked)}><h2>{stocked ? 'Physical goods' : 'Other expenses'}</h2>
            {stocked && <SortBar t={t} />}<table>
              <thead><tr><th>{stocked ? 'Product' : 'Expense'}</th>{stocked && <><th className="hide-s">Unit</th><Th t={t} k="low" className="r hide-s" /><Th t={t} k="price" className="r" /></>}<th><span className="sr">Change</span></th></tr></thead>
              <tbody>{paged(lines, t).map(({ c, m }, i, page) => (
                <Fragment key={m ? `p${m.id}` : `c${c.id}`}>
                  {c !== page[i - 1]?.c && <tr className="sub group">
                    <th scope="rowgroup"><div><span>{c.name} {!c.active && <span className="tag">Inactive</span>}</span>{!stocked && <Add c={c} />}</div></th>
                    {stocked && <><td className="hide-s" /><td className="hide-s" /><td className="r"><Add c={c} /></td></>}
                    <td className="r acts"><Change kind="category" row={c} /></td>
                  </tr>}
                  {m && <tr>
                    <td>{stocked ? <Link className="name" href={`/products/${m.id}`}>{m.name}</Link> : <span className="name">{m.name}</span>} {!m.active && <span className="tag">Inactive</span>}{stocked && <div className="small muted show-s">per {m.unit}</div>}</td>
                    {stocked && <><td className="hide-s muted">{m.unit}</td><td className="r hide-s">{m.min_stock > 0 ? num(m.min_stock) : <span className="muted">–</span>}</td><td className="r">{m.last_price ? cash(m.last_price) : <span className="muted">–</span>}</td></>}
                    <td className="r acts"><Change kind="product" row={m} /></td>
                  </tr>}
                </Fragment>
              ))}</tbody>
            </table>
            <Pager page={t.page} total={lines.length} onPage={t.go} />
          </section>
        );
      })}</div>
      {del && <DeleteModal what={del.kind} name={del.row.name} path={`${del.kind === 'category' ? '/categories' : '/materials'}/${del.row.id}`} onClose={() => setDel(null)} onDone={() => { setDel(null); void reload(); }} />}
      {edit && <QuickAdd kind={edit.kind} meta={meta} record={edit.record} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}
