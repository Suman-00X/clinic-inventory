'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useSession } from '@/lib/session';
import Icon from './Icon';

export function EntryButtons({ product }: { product?: string }) {
  const { can } = useSession();
  const q = product ? `?product=${product}` : '';
  return (
    <div className="entry-buttons">
      {can.purchase && <Link className="btn primary" href={`/add${q}`}><Icon name="plus" size={18} />Add expense</Link>}
      {can.use && <Link className="btn out" href={`/take-out${q}`}><Icon name="out" size={18} />Take out</Link>}
    </div>
  );
}

/** The heading shared by Stock, Products and Suppliers. */
export default function InventoryTabs({ children }: { children?: ReactNode }) {
  const { can } = useSession();
  const path = usePathname();
  const tabs = [['/stock', 'Stock'], ...(can.view ? [['/products', 'Products'], ['/suppliers', 'Suppliers']] : [])];
  return (
    <>
      <div className="head"><h1>Inventory</h1><EntryButtons /></div>
      <div className="head tabs-row">
        {tabs.length > 1 && <nav className="tabs" aria-label="Inventory">{tabs.map(([h, l]) => <Link key={h} href={h} aria-current={path === h ? 'page' : undefined}>{l}</Link>)}</nav>}
        {children && <div className="row">{children}</div>}
      </div>
    </>
  );
}
