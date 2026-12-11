// علامة PrimeView وعلامة برايم كاش، وتوقيع الشركة
import { SITE_URL } from '../lib/config';

const BASE = import.meta.env.BASE_URL;

export function Logo({ size = 'md', sub = 'لوحة إدارة الشركة' }: { size?: 'sm' | 'md' | 'lg'; sub?: string | null }) {
  return (
    <span className={`logo logo-${size}`}>
      <img className="logo-mark" src={`${BASE}favicon.svg`} alt="" />
      <span className="logo-text">
        <span className="logo-word">Prime<b>View</b></span>
        {sub && <small className="logo-sub">{sub}</small>}
      </span>
    </span>
  );
}
export const CashMark = ({ size = 20 }: { size?: number }) => <img src={`${BASE}primecash.svg`} width={size} height={size} alt="" />;
export const ViewMark = ({ size = 20 }: { size?: number }) => <img src={`${BASE}favicon.svg`} width={size} height={size} alt="" />;

export function Credit() {
  return (
    <a className="pv-credit" href={SITE_URL} target="_blank" rel="noopener" aria-label="تصميم وتطوير برايم فيو PrimeView">
      <img src={`${BASE}favicon.svg`} alt="" />
      <span className="pv-en">Powered by <b>jad_kraeem</b> · Prime<span className="pv-view">View</span></span>
      <span className="pv-ar">برايم فيو</span>
    </a>
  );
}
