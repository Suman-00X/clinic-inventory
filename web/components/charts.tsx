'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { compact, day, money, num, whole } from '@/lib/format';

type Bucket = { label: string; from: string; to: string; stocked: number; other: number };

function niceMax(v: number) {
  if (v <= 0) return 4;
  const step = 10 ** Math.floor(Math.log10(v / 4));
  const unit = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((k) => k * step * 4 >= v)! * step;
  return unit * 4;
}

/** The chart is drawn at its real width, so its text stays readable on phones. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => e.contentRect.width > 0 && setWidth(Math.round(e.contentRect.width)));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

/** One hover and click area per column. On touch, the first tap shows the numbers and the second opens them. */
function useColumns(hrefs: string[]) {
  const parts = useRef<string | null>(null);
  const router = useRouter();
  const [hover, setHover] = useState<number | null>(null);
  const armed = useRef<number | null>(null);
  const touch = useRef(false);
  const area = (i: number, label: string, x: number, width: number, height: number) => (
    <a key={i} href={hrefs[i]} aria-label={label}
      onPointerDown={(e) => { touch.current = e.pointerType === 'touch'; }}
      onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        setHover(i);
        if (touch.current && armed.current !== i) armed.current = i;
        else router.push(hrefs[i]);
      }}>
      <rect x={x} y={0} width={width} height={height} fill="transparent" />
    </a>
  );
  /** A smaller target on top of a column, with its own link. */
  const part = (i: number, href: string, label: string, x: number, y: number, width: number, height: number) => (
    <a key={href} href={href} aria-label={label} onPointerDown={(e) => { touch.current = e.pointerType === 'touch'; }} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        setHover(i);
        if (touch.current && parts.current !== href) { parts.current = href; armed.current = i; } else router.push(href);
      }}><rect x={x} y={y} width={width} height={height} fill="transparent" /></a>
  );
  return { hover, setHover, area, part };
}

function Tip({ i, count, left, title, hint = 'Click a colour to open its list', children }: { i: number; count: number; left: string; title: string; hint?: string; children: ReactNode }) {
  return <div className="tip" style={{ left, transform: `translateX(${i >= count / 2 ? '-105%' : '5%'})` }}><b>{title}</b>{children}<span className="muted">{hint}</span></div>;
}

/** Expenses over time, as stacked bars or two lines. Each colour opens only its own transactions; the space around it opens both. */
export function TrendChart({ data }: { data: Bucket[] }) {
  const [box, W] = useWidth();
  const [kind, setKind] = useState<'bar' | 'line'>('bar');
  useEffect(() => { if (localStorage.getItem('chart') === 'line') setKind('line'); }, []);
  const choose = (k: 'bar' | 'line') => { setKind(k); localStorage.setItem('chart', k); };
  const { hover, setHover, area, part } = useColumns(data.map((d) => `/entries?type=purchase&from=${d.from}&to=${d.to}`));
  // Adjustments can make a period negative; those show in the tooltip and table.
  const clamp = (n: number) => Math.max(n, 0);
  const max = niceMax(Math.max(...data.map((d) => (kind === 'bar' ? clamp(d.stocked) + clamp(d.other) : Math.max(d.stocked, d.other, 0)))));
  const H = 240, L = 52, B = 28, T = 10;
  const plot = H - B - T;
  const band = (W - L) / data.length;
  const bar = Math.min(24, band * 0.6);
  const y = (v: number) => T + plot - (v / max) * plot;
  const mid = (i: number) => L + (i + 0.5) * band;
  // Axis labels: "Q3 '26-27", "Dec '26", and for days or weeks just the first day, "3 Dec".
  const short = ({ label }: Bucket) =>
    /^\d/.test(label) ? label.split(' ').slice(0, 2).join(' ') : label.startsWith('Q') ? label.replace('FY 20', "'") : label.replace(/ 20(\d\d)$/, " '$1");
  const every = Math.max(1, Math.ceil((data[0].label.startsWith('Q') || data[0].label.startsWith('FY') ? 76 : 52) / band));
  const h = hover === null ? null : data[hover];
  const top = (x: number, yy: number, height: number) => {
    const r = Math.min(4, height);
    return `M${x},${yy + height}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bar - r}Q${x + bar},${yy} ${x + bar},${yy + r}V${yy + height}Z`;
  };
  return (
    <div className="chart">
      <div className="head tight">
        <div className="legend"><span><i className="s1" />Products bought</span><span><i className="s2" />Other expenses</span></div>
        <div className="seg" role="group" aria-label="Chart type">{(['bar', 'line'] as const).map((k) => <button key={k} aria-pressed={kind === k} onClick={() => choose(k)}>{k === 'bar' ? 'Bars' : 'Lines'}</button>)}</div>
      </div>
      <div className="chart-box" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} height={H} role="group" aria-label="Expenses over time. The table below has the numbers." onMouseLeave={() => setHover(null)}>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line x1={L} x2={W} y1={y((max * i) / 4)} y2={y((max * i) / 4)} className="grid" />
              <text x={L - 8} y={y((max * i) / 4) + 4} textAnchor="end">{compact((max * i) / 4)}</text>
            </g>
          ))}
          {data.map((d, i) => (data.length - 1 - i) % every === 0 && <text key={d.from} x={Math.min(mid(i), W - 20)} y={H - 8} textAnchor="middle">{short(d)}</text>)}
          {kind === 'bar' ? data.map((d, i) => {
            const x = mid(i) - bar / 2;
            const p = clamp(d.stocked), e = clamp(d.other);
            const pH = (p / max) * plot, eH = (e / max) * plot;
            const gap = p && e ? 2 : 0;
            return (
              <g key={d.from} opacity={hover === null || hover === i ? 1 : 0.45}>
                {p > 0 && (e > 0 ? <rect x={x} y={y(p)} width={bar} height={pH} className="s1" /> : <path d={top(x, y(p), pH)} className="s1" />)}
                {e > 0 && eH > gap && <path d={top(x, y(p + e), eH - gap)} className="s2" />}
              </g>
            );
          }) : <>
            {hover !== null && <line x1={mid(hover)} x2={mid(hover)} y1={T} y2={T + plot} className="grid" />}
            {(['stocked', 'other'] as const).map((k, s) => (
              <g key={k}>
                <polyline className={`line-s${s + 1}`} points={data.map((d, i) => `${mid(i)},${y(clamp(d[k]))}`).join(' ')} />
                {data.map((d, i) => <circle key={d.from} cx={mid(i)} cy={y(clamp(d[k]))} r={hover === i ? 6 : 4} className={`s${s + 1} ring`} />)}
              </g>
            ))}
          </>}
          {data.map((d, i) => area(i, `${d.label}: ${whole(d.stocked + d.other)}. Open all transactions.`, L + i * band, band, H))}
          {data.map((d, i) => (['stocked', 'other'] as const).map((k) => {
            const v = clamp(d[k]);
            if (!v) return null;
            const href = `/entries?type=purchase&stocked=${k === 'stocked' ? 1 : 0}&from=${d.from}&to=${d.to}`;
            const label = `${k === 'stocked' ? 'Products bought' : 'Other expenses'}, ${d.label}: ${whole(v)}. Open transactions.`;
            const width = Math.max(bar, Math.min(band, 24)), x = mid(i) - width / 2;
            if (kind === 'line') return part(i, href, label, x, y(v) - 12, width, 24);
            const base = k === 'stocked' ? 0 : clamp(d.stocked);
            return part(i, href, label, x, y(base + v), width, Math.max(2, y(base) - y(base + v)));
          }))}
        </svg>
        {h && hover !== null && (
          <Tip i={hover} count={data.length} left={`${(mid(hover) / W) * 100}%`} title={h.label}>
            <span><i className="s1" />Products bought <em>{whole(h.stocked)}</em></span>
            <span><i className="s2" />Other expenses <em>{whole(h.other)}</em></span>
            <span>Total <em>{whole(h.stocked + h.other)}</em></span>
          </Tip>
        )}
      </div>
      <details>
        <summary>Show data</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Period</th><th className="r">Products</th><th className="r">Other</th><th className="r">Total</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.from}><td><Link href={`/entries?type=purchase&from=${d.from}&to=${d.to}`}>{d.label}</Link></td><td className="r">{whole(d.stocked)}</td><td className="r">{whole(d.other)}</td><td className="r">{whole(d.stocked + d.other)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

type Purchase = { id: number; day: string; qty: number; price: number; amount: number; supplier: string };

/** Two charts sharing one time axis: price per unit above, quantity below. The latest 30 purchases. */
export function PriceChart({ data: all, unit }: { data: Purchase[]; unit: string }) {
  const [box, W] = useWidth();
  const data = all.slice(-30);
  const { hover, setHover, area } = useColumns(data.map((d) => `/entries/${d.id}`));
  const L = 64, T = 26, P = 130, Q0 = T + P + 34, Q = 80, H = Q0 + Q + 26;
  const band = (W - L) / data.length;
  const bar = Math.min(24, band * 0.6);
  const mid = (i: number) => L + (i + 0.5) * band;
  const lo = Math.min(...data.map((d) => d.price)), hi = Math.max(...data.map((d) => d.price));
  const pad = (hi - lo) * 0.15 || hi * 0.1 || 1;
  const from = Math.max(0, lo - pad), to = hi + pad;
  const yp = (v: number) => T + P - ((v - from) / (to - from)) * P;
  const maxQ = niceMax(Math.max(...data.map((d) => d.qty)));
  const yq = (v: number) => Q0 + Q - (v / maxQ) * Q;
  const every = Math.max(1, Math.ceil(56 / band));
  const h = hover === null ? null : data[hover];
  return (
    <div className="chart">
      <div className="chart-box" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} height={H} role="group" aria-label="Price per unit and quantity of each purchase. The table below has the numbers." onMouseLeave={() => setHover(null)}>
          <text x={0} y={12} className="title">Price per {unit}</text>
          {[0, 1, 2].map((i) => { const v = from + ((to - from) * i) / 2; return <g key={i}><line x1={L} x2={W} y1={yp(v)} y2={yp(v)} className="grid" /><text x={L - 8} y={yp(v) + 4} textAnchor="end">{money(Math.round(v))}</text></g>; })}
          <text x={0} y={Q0 - 12} className="title">Quantity bought ({unit})</text>
          {[0, maxQ / 2, maxQ].map((v) => <g key={v}><line x1={L} x2={W} y1={yq(v)} y2={yq(v)} className="grid" /><text x={L - 8} y={yq(v) + 4} textAnchor="end">{num(v)}</text></g>)}
          {hover !== null && <line x1={mid(hover)} x2={mid(hover)} y1={T} y2={Q0 + Q} className="grid" />}
          {data.map((d, i) => <rect key={d.id} x={mid(i) - bar / 2} y={yq(d.qty)} width={bar} height={Q0 + Q - yq(d.qty)} rx={2} className="s2" opacity={hover === null || hover === i ? 1 : 0.45} />)}
          <polyline className="line-s1" points={data.map((d, i) => `${mid(i)},${yp(d.price)}`).join(' ')} />
          {data.map((d, i) => <circle key={d.id} cx={mid(i)} cy={yp(d.price)} r={hover === i ? 6 : 4} className="s1 ring" />)}
          {data.map((d, i) => (data.length - 1 - i) % every === 0 && <text key={d.id} x={Math.min(mid(i), W - 24)} y={H - 6} textAnchor="middle">{day(d.day).replace(/ 20(\d\d)$/, W / data.length > 90 ? " '$1" : '')}</text>)}
          {data.map((d, i) => area(i, `${day(d.day)}: ${num(d.qty)} ${unit} at ${money(d.price)} each. Open entry.`, L + i * band, band, H))}
        </svg>
        {h && hover !== null && (
          <Tip i={hover} count={data.length} left={`${(mid(hover) / W) * 100}%`} title={day(h.day)} hint="Click to open">
            <span><i className="s1" />Per {unit} <em>{money(h.price)}</em></span>
            <span><i className="s2" />Quantity <em>{num(h.qty)} {unit}</em></span>
            <span>Total <em>{money(h.amount)}</em></span><span className="muted">{h.supplier}</span>
          </Tip>
        )}
      </div>
      {all.length > 30 && <p className="muted small">Showing the latest 30 of {all.length} purchases.</p>}
    </div>
  );
}

export function RankBars({ rows, empty }: { rows: { id: number; name: string; amount: number; href: string }[]; empty: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.id}><Link href={r.href}>
          <span>{r.name}</span><b>{whole(r.amount)}</b>
          <div className="track"><div style={{ width: `${(Math.max(r.amount, 0) / max) * 100}%` }} /></div>
        </Link></li>
      ))}
    </ul>
  );
}
