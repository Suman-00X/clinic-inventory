'use client';
import { useRouter } from 'next/navigation';
import { usePrevious } from '@/lib/back';
import Icon from './Icon';

const NAMES: Record<string, string> = {
  '/': 'Dashboard', '/stock': 'Inventory', '/products': 'Products', '/suppliers': 'Suppliers', '/entries': 'Transactions', '/bills': 'Bills',
  '/alerts': 'Alerts', '/settings': 'Settings', '/add': 'Add expense', '/take-out': 'Take out',
};
const nameOf = (path: string) => NAMES[path] ?? (path.startsWith('/products/') ? 'Product' : path.startsWith('/entries/') ? 'Transaction' : 'previous page');

/** Returns to the page the person came from; `fallback` is used when this page was opened directly. */
export default function BackLink({ fallback }: { fallback: string }) {
  const router = useRouter();
  const from = usePrevious();
  return (
    <button type="button" className="back" onClick={() => (from ? router.back() : router.push(fallback))}>
      <span className="back-icon"><Icon name="back" size={20} /></span>Back to {nameOf(from ?? fallback)}
    </button>
  );
}
