import { dateTime, isPriced, money, num } from '@/lib/format';

/** Original, each correction, and the net. */
export default function Calculation({ entry, adjustments, highlight }: { entry: any; adjustments: any[]; highlight?: string | null }) {
  const q = entry.qty !== null;
  const priced = isPriced(entry);
  return (
    <div className="calc">
      {adjustments.length > 0 && <div><span>Original</span>{q && <span>{num(entry.qty)} {entry.unit}</span>}{priced && <span>{money(entry.amount)}</span>}</div>}
      {adjustments.map((a) => {
        const show = (n: number, text: string) => (n ? `${n > 0 ? '+' : '−'}${text}` : '');
        return <div key={a.id} id={`adj-${a.seq}`} className={`sub-entry ${(a.amount || a.qty) < 0 ? 'minus' : 'plus'} ${highlight === String(a.seq) ? 'is-target' : ''}`}><span><b>#{entry.serial}.{a.seq}</b> Correction: {a.reason}<small>{a.created_by_name} · {dateTime(a.created_at)}{a.proof_id && <> · <a href={`/api/proofs/${a.proof_id}`} target="_blank" rel="noreferrer">Photo</a></>}</small></span>
          {q && <span>{show(a.qty, num(Math.abs(a.qty)))}</span>}{priced && <span>{show(a.amount, money(Math.abs(a.amount)))}</span>}</div>;
      })}
      <div className="total"><span>{adjustments.length ? 'Now' : 'Total'}</span>{q && <span>{num(entry.net_qty)} {entry.unit}</span>}{priced && <span>{money(entry.net_amount)}</span>}</div>
    </div>
  );
}
