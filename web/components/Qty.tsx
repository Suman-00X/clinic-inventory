import { num } from '@/lib/format';

/** A quantity in a table: the digits line up on the right and the units on the left. `was` is the figure before corrections. */
export default function Qty({ n, unit, was }: { n: number; unit?: string | null; was?: number }) {
  return <span className="qty"><span>{num(n)}</span><i>{unit}</i>{was !== undefined && was !== n && <s>{num(was)}</s>}</span>;
}
