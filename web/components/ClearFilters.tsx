import Icon from './Icon';

/** Shown only while something is filtered. */
export default function ClearFilters({ count, onClear }: { count: number; onClear: () => void }) {
  return count > 0 && <button type="button" className="btn clear" onClick={onClear}><Icon name="x" size={16} />Clear {count > 1 ? `${count} filters` : 'filter'}</button>;
}
