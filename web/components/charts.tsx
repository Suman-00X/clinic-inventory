'use client';
import { useState } from 'react';
import { compact, whole } from '@/lib/format';

type Bucket = { label: string; from: string; purchase: number; expense: number };

function niceMax(v: number) {
  if (v <= 0) return 100_00;
  const step = 10 ** Math.floor(Math.log10(v / 4));
  const unit = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((k) => k * step * 4 >= v)! * step;
  return unit * 4;
}

/** Stacked columns: purchases + expenses per period. */
export function TrendChart({ data }: { data: Bucket[] }) {
  const [hover, setHover] = useState<number | null>(null);
  // Adjustments can make a period negative; those show in the tooltip and table.
  const clamp = (n: number) => Math.max(n, 0);
  const max = niceMax(Math.max(...data.map((d) => clamp(d.purchase) + clamp(d.expense))));
  const W = 720, H = 240, L = 52, B = 28, T = 10;
  const plot = H - B - T;
  const band = (W - L) / data.length;
  const bar = Math.min(24, band * 0.6);
  const y = (v: number) => T + plot - (v / max) * plot;
  // Axis labels: "Q3 '26-27", "Dec '26", and for days or weeks just the first day, "3 Dec".
  const short = ({ label }: Bucket) =>
    /^\d/.test(label) ? label.split(' ').slice(0, 2).join(' ') : label.startsWith('Q') ? label.replace('FY 20', "'") : label.replace(/ 20(\d\d)$/, " '$1");
  const every = data.length <= 8 ? 1 : Math.max(2, Math.ceil(data.length / 9));
  const h = hover === null ? null : data[hover];
  const top = (x: number, yy: number, height: number) => {
    const r = Math.min(4, height);
    return `M${x},${yy + height}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bar - r}Q${x + bar},${yy} ${x + bar},${yy + r}V${yy + height}Z`;
  };
  return (
    <div className="chart">
      <div className="legend"><span><i className="s1" />Purchases</span><span><i className="s2" />Expenses</span></div>
      <div className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Purchases and expenses over time. The table below has the numbers." onMouseLeave={() => setHover(null)}>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line x1={L} x2={W} y1={y((max * i) / 4)} y2={y((max * i) / 4)} className="grid" />
              <text x={L - 8} y={y((max * i) / 4) + 4} textAnchor="end">{compact((max * i) / 4)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = L + i * band + (band - bar) / 2;
            const p = clamp(d.purchase), e = clamp(d.expense);
            const pH = (p / max) * plot, eH = (e / max) * plot;
            const gap = p && e ? 2 : 0;
            return (
              <g key={d.from} opacity={hover === null || hover === i ? 1 : 0.45}>
                {p > 0 && (e > 0 ? <rect x={x} y={y(p)} width={bar} height={pH} className="s1" /> : <path d={top(x, y(p), pH)} className="s1" />)}
                {e > 0 && eH > gap && <path d={top(x, y(p + e), eH - gap)} className="s2" />}
                {(data.length - 1 - i) % every === 0 && <text x={x + bar / 2} y={H - 8} textAnchor="middle">{short(d)}</text>}
                <rect x={L + i * band} y={0} width={band} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div className="tip" style={{ left: `${((L + (hover + 0.5) * band) / W) * 100}%`, transform: `translateX(${hover > data.length / 2 ? '-105%' : '5%'})` }}>
            <b>{h.label}</b>
            <span><i className="s1" />Purchases <em>{whole(h.purchase)}</em></span>
            <span><i className="s2" />Expenses <em>{whole(h.expense)}</em></span>
            <span>Total <em>{whole(h.purchase + h.expense)}</em></span>
          </div>
        )}
      </div>
      <details>
        <summary>Show data</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Period</th><th className="r">Purchases</th><th className="r">Expenses</th><th className="r">Total</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.from}><td>{d.label}</td><td className="r">{whole(d.purchase)}</td><td className="r">{whole(d.expense)}</td><td className="r">{whole(d.purchase + d.expense)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function RankBars({ rows, empty }: { rows: { id: number; name: string; note?: string; amount: number }[]; empty: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.id} title={`${r.name}: ${whole(r.amount)}`}>
          <span>{r.name} {r.note && <span className="muted">{r.note}</span>}</span>
          <b>{whole(r.amount)}</b>
          <div className="track"><div style={{ width: `${(Math.max(r.amount, 0) / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
