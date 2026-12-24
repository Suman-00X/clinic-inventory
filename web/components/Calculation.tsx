import { dateTime, isPriced, money, num } from '@/lib/format';

/** Original, each reversal or correction, and the net. */
export default function Calculation({ entry, adjustments, highlight }: { entry: any; adjustments: any[]; highlight?: string | null }) {
  const q = entry.qty !== null;
  const priced = isPriced(entry);
  return (
    <div className="calc">
      <div><span>Original</span>{q && <span>{num(entry.qty)} {entry.unit}</span>}{priced && <span>{money(entry.amount)}</span>}</div>
      {adjustments.map((a) => {
        const s = a.kind === 'reversal' ? '−' : '+';
        return <div key={a.id} id={`adj-${a.seq}`} className={`sub-entry ${s === '−' ? 'minus' : 'plus'} ${highlight === String(a.seq) ? 'is-target' : ''}`}><span><b>#{entry.serial}.{a.seq}</b> <span className={`tag ${s === '−' ? 'b' : 'g'}`}>{s === '−' ? 'Reversal' : 'Correction'}</span> {a.reason}<small>{a.created_by_name} · {dateTime(a.created_at)}{a.proof_id && <> · <a href={`/api/proofs/${a.proof_id}`} target="_blank" rel="noreferrer">Photo</a></>}</small></span>
          {q && <span>{a.qty ? `${s}${num(a.qty)}` : ''}</span>}{priced && <span>{a.amount ? `${s}${money(a.amount)}` : ''}</span>}</div>;
      })}
      <div className="total"><span>Net</span>{q && <span>{num(entry.net_qty)} {entry.unit}</span>}{priced && <span>{money(entry.net_amount)}</span>}</div>
    </div>
  );
}
