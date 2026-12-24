'use client';
import Link from 'next/link';
import { useState } from 'react';
import DeleteModal from '@/components/DeleteModal';
import Icon from '@/components/Icon';
import InventoryTabs from '@/components/InventoryTabs';
import QuickAdd, { type Kind } from '@/components/QuickAdd';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { money } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function ProductsPage() {
  const { can } = useSession();
  const { data: meta, error, reload } = useApi('/meta');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ kind: Kind; record?: any } | null>(null);
  const [del, setDel] = useState<{ kind: 'category' | 'product'; row: any } | null>(null);
  if (!can.view) return <Alert>You don't have permission to see this list.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  const Change = ({ kind, row }: { kind: 'category' | 'product'; row: any }) => <span className="row nowrap">{can.edit && <button className="link" onClick={() => setEdit({ kind, record: row })}>Edit</button>}{can.delete && <button className="link bad" onClick={() => setDel({ kind, row })}>Delete</button>}</span>;
  const has = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const products = (c: any) => meta.materials.filter((m: any) => m.category_id === c.id && (has(m.name) || has(c.name)));
  const section = (stocked: boolean) => meta.categories.filter((c: any) => c.stocked === stocked && (has(c.name) || products(c).length));
  return (
    <>
      <InventoryTabs>{can.purchase && <>
        <button className="btn" onClick={() => setEdit({ kind: 'category' })}><Icon name="plus" size={18} />New category</button>
        <button className="btn" onClick={() => setEdit({ kind: 'product' })}><Icon name="plus" size={18} />New product</button></>}
      </InventoryTabs>
      <div className="row filters"><input type="search" placeholder="Search categories and products" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Alert>{error}</Alert>
      {section(true).map((c: any) => (
        <section className="card" key={c.id}>
          <div className="head tight"><h2><Link href={`/entries?category=${c.id}`}>{c.name}</Link> <Tags c={c} /></h2><div className="row">
            {c.active && can.purchase && <button className="link" onClick={() => setEdit({ kind: 'product', record: { category_id: c.id } })}>+ Product</button>}<Change kind="category" row={c} /></div></div>
          {products(c).length ? <ul className="plain">{products(c).map((m: any) => (
            <li key={m.id}><span><Link href={`/products/${m.id}`}>{m.name}</Link> {!m.active && <span className="tag">Inactive</span>}<span className="muted small"> per {m.unit}{m.last_price && ` · last ${money(m.last_price)}`}</span></span><Change kind="product" row={m} /></li>
          ))}</ul> : <p className="muted">No products yet.</p>}
        </section>
      ))}
      <section className="card"><h2>Other expenses, not in the inventory</h2>
        <ul className="plain">{section(false).map((c: any) => <li key={c.id}><span><Link href={`/entries?category=${c.id}`}>{c.name}</Link> <Tags c={c} /></span><Change kind="category" row={c} /></li>)}</ul>
      </section>
      {del && <DeleteModal what={del.kind} name={del.row.name} path={`${del.kind === 'category' ? '/categories' : '/materials'}/${del.row.id}`} onClose={() => setDel(null)} onDone={() => { setDel(null); void reload(); }} />}
      {edit && <QuickAdd kind={edit.kind} meta={meta} record={edit.record} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

const Tags = ({ c }: { c: any }) => <>{!c.active && <span className="tag">Inactive</span>} {c.proof_required && <span className="tag">Bill photo required</span>}</>;
