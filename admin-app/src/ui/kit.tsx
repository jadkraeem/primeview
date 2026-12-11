// قطع مشتركة: رأس الصفحة، بطاقة رقم، واختيار واحد من عدة
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h2>{title}</h2>{sub && <p className="muted">{sub}</p>}</div>
      {children && <div className="row row-start">{children}</div>}
    </div>
  );
}
/** بطاقة رقم تفتح الصفحة التي تفصّله */
export function Stat({ label, value, to, tone, note }: { label: string; value: ReactNode; to: string; tone?: 'ok' | 'warn' | 'bad' | 'brand'; note?: string }) {
  return (
    <Link className={`kpi stat${tone ? ` is-${tone}` : ''}`} to={to}>
      <small>{label}</small><b>{value}</b>{note && <span className="kpi-vs">{note}</span>}
    </Link>
  );
}
export function Seg<K extends string>({ value, options, onChange, label }: { value: K; options: Array<[K, string]>; onChange: (k: K) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'is-on' : ''} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}
