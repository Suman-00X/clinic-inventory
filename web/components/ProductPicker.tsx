'use client';
import { useState } from 'react';
import { useUnselect } from '@/lib/unselect';
import Icon, { type IconName } from './Icon';

type Tile = { id: number; name: string; note?: string; tone?: 'low' | 'none'; disabled?: boolean };
const iconOf = (c: any): IconName =>
  /medic|drug|pharma|vaccin/i.test(c.name) ? 'pill' : /lab|test/i.test(c.name) ? 'flask' : /rent|electric|internet|bills/i.test(c.name) ? 'home'
  : /repair|equip|mainten/i.test(c.name) ? 'tool' : /office|station|paper/i.test(c.name) ? 'page' : c.stocked ? 'box' : 'bill';

/** Category first, then its products as cards. Once chosen, it folds into one line that can be changed. */
export default function ProductPicker({ categories, products, category, value, onCategory, onProduct, onNewCategory, onNewProduct, error }: {
  categories: any[]; products: Tile[]; category: string; value: string; onCategory: (id: string) => void; onProduct: (id: string) => void;
  onNewCategory?: () => void; onNewProduct?: () => void; error?: string;
}) {
  const [q, setQ] = useState('');
  const tap = useUnselect();
  const chosen = products.find((p) => String(p.id) === value);
  const cat = categories.find((c) => String(c.id) === category);
  if (chosen && cat) return (
    <div className="picked" title="Double-click to unselect" onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) tap(`p${value}`, true, () => onProduct('')); }}>
      <span className="tile-icon"><Icon name={iconOf(cat)} size={24} /></span>
      <span className="picked-name"><b>{chosen.name}</b><small>{cat.name}{chosen.note && ` · ${chosen.note}`}</small></span>
      <button type="button" className="btn" onClick={() => { setQ(''); onProduct(''); }}>Change</button>
    </div>
  );
  const words = q.trim().toLowerCase().split(/\s+/);
  const shown = products.filter((p) => words.every((w) => p.name.toLowerCase().includes(w)));
  const group = (label: string, list: any[], last?: boolean) => (list.length > 0 || last) && (
    <div className="cat-group"><span className="cat-label">{label}</span>
      <div className="cats">{list.map((c) => (
        <button type="button" key={c.id} className="cat" aria-pressed={category === String(c.id)} title={category === String(c.id) ? 'Double-click to unselect' : undefined} onClick={() => tap(`c${c.id}`, category === String(c.id), () => onCategory(''), () => { setQ(''); onCategory(String(c.id)); })}><Icon name={iconOf(c)} size={20} />{c.name}</button>
      ))}{last && onNewCategory && <button type="button" className="cat dashed" onClick={onNewCategory}><Icon name="plus" size={18} />New category</button>}</div>
    </div>
  );
  const other = categories.filter((c) => !c.stocked);
  return (
    <div className="picker" role="group" aria-label="Category and product">
      {group('Kept in the inventory', categories.filter((c) => c.stocked), !other.length && Boolean(onNewCategory))}
      {group('Other expenses', other, Boolean(other.length && onNewCategory))}
      {!cat ? <p className="picker-hint"><Icon name="up" size={18} />Choose a category to see its products.</p> : (
        <div className="tiles-box">
          <div className="tiles-head"><b>{cat.name}</b>{products.length > 6 && <span className="tile-search"><Icon name="search" size={18} /><input type="search" aria-label={`Search ${cat.name}`} placeholder={`Search ${products.length} products`} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (shown[0] && !shown[0].disabled) onProduct(String(shown[0].id)); } }} /></span>}</div>
          <div className="tiles">
            {shown.map((p) => <button type="button" key={p.id} className={`tile ${p.tone ?? ''}`} disabled={p.disabled} onClick={() => onProduct(String(p.id))}><span>{p.name}</span>{p.note && <small>{p.note}</small>}</button>)}
            {onNewProduct && <button type="button" className="tile dashed" onClick={onNewProduct}><span><Icon name="plus" size={18} />New product</span></button>}
          </div>
          {!shown.length && <p className="muted small">{q ? `Nothing matches “${q}”.` : 'No products here yet.'}</p>}
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}
