'use client';
import Link from 'next/link';
import { useState } from 'react';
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
import { money } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function ProductsPage() {
  const { can } = useSession();
  const { data: meta, error, reload } = useApi('/meta');
  const [q, setQ] = useKept('products.q', '');
  const [cat, setCat] = useKept('products.cat', '');
  const [status, setStatus] = useKept('products.status', '');
  const [edit, setEdit] = useState<{ kind: Kind; record?: any } | null>(null);
  const [del, setDel] = useState<{ kind: 'category' | 'product'; row: any } | null>(null);
  if (!can.view) return <Alert>You don't have permission to see this list.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <Loading />;
  const Change = ({ kind, row }: { kind: 'category' | 'product'; row: any }) => <span className="row nowrap">{can.lists && <button className="link" onClick={() => setEdit({ kind, record: row })}>Edit</button>}{can.lists && <button className="link bad" onClick={() => setDel({ kind, row })}>Delete</button>}</span>;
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
      <div className="masonry">{shown.map((c: any) => (
        <section className="card" key={c.id}>
          <div className="head tight"><h2>{c.name} <Tags c={c} /></h2><div className="row">
            {c.active && can.purchase && <button className="link" onClick={() => setEdit({ kind: 'product', record: { category_id: c.id } })}>+ Product</button>}<Change kind="category" row={c} /></div></div>
          {products(c).length ? <ul className="plain">{products(c).map((m: any) => (
            <li key={m.id}><span>{c.stocked ? <Link href={`/products/${m.id}`}>{m.name}</Link> : m.name} {!m.active && <span className="tag">Inactive</span>}{m.unit && <span className="muted small"> per {m.unit}{m.last_price && ` · last ${money(m.last_price)}`}</span>}</span><Change kind="product" row={m} /></li>
          ))}</ul> : <p className="muted">No products yet.</p>}
        </section>
      ))}</div>
      {del && <DeleteModal what={del.kind} name={del.row.name} path={`${del.kind === 'category' ? '/categories' : '/materials'}/${del.row.id}`} onClose={() => setDel(null)} onDone={() => { setDel(null); void reload(); }} />}
      {edit && <QuickAdd kind={edit.kind} meta={meta} record={edit.record} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

const Tags = ({ c }: { c: any }) => <>{!c.active && <span className="tag">Inactive</span>} {!c.stocked && <span className="tag o">Expense</span>}</>;
