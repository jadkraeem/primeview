// =========================================================
// الهيكل: مبدّل بين «الشركة» و«برايم كاش»، قائمة القسم المفتوح، وشريط الحفظ عند وجود تغييرات.
// =========================================================
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { ExternalLink, LogOut, Menu, Moon, RotateCcw, Save, Sun, X } from 'lucide-react';
import { PRIMECASH_URL, SITE_URL } from '../lib/config';
import { AREAS, areaOf, type Area } from '../lib/nav';
import { SECTION_LABEL, useContent } from '../lib/content';
import { useBusinessData } from '../lib/business';
import { CashMark, Credit, Logo, ViewMark } from './brand';
import { useDialogs } from './dialog';
import { StateBox } from './states';
import { useTheme } from './theme';
import { useToast } from './toast';

function SaveBar() {
  const { dirty, saving, save, discard } = useContent();
  const dialogs = useDialogs();
  const toast = useToast();
  if (!dirty.length) return null;
  async function go() {
    const err = await save((names) => dialogs.confirm(`تغيّر قسم «${names}» من جهاز آخر بعد فتحك للصفحة. هل تحفظ نسختك فوقه؟`, { ok: 'احفظ نسختي' }));
    if (err) toast(err, true); else toast('تم الحفظ ✓ التغييرات ظاهرة الآن.');
  }
  return (
    <div className="save-bar" role="region" aria-label="تغييرات غير محفوظة">
      <span><b>تغييرات غير محفوظة</b><small>{dirty.map((k) => SECTION_LABEL[k] || k).join('، ')}</small></span>
      <button className="btn btn-ghost btn-sm" type="button" disabled={saving} onClick={async () => { if (await dialogs.confirm('تتراجع عن كل التغييرات غير المحفوظة؟', { ok: 'تراجع' })) discard(); }}><RotateCcw size={15} /> تراجع</button>
      <button className="btn btn-primary btn-sm" type="button" disabled={saving} onClick={go}><Save size={15} /> {saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
    </div>
  );
}

export default function Shell({ onSignOut }: { onSignOut: () => void }) {
  const { theme, toggle } = useTheme();
  const loc = useLocation();
  const nav = useNavigate();
  const dialogs = useDialogs();
  const { dirty, error: contentError, reload: reloadContent } = useContent();
  const biz = useBusinessData();
  const [open, setOpen] = useState(false);
  const area = areaOf(loc.pathname);
  const fresh = { companyOrders: biz.companyOrders.filter((o) => o.status === 'new').length, cashOrders: biz.cashOrders.filter((o) => o.status === 'new').length, trialOrders: biz.trialOrders.filter((o) => o.status === 'new').length, errors: biz.openErrors };
  const areaFresh: Record<Area, number> = { company: fresh.companyOrders, primecash: fresh.cashOrders + fresh.trialOrders };
  const title = AREAS[area].nav.find((n) => n.to === loc.pathname)?.label || AREAS[area].label;

  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); document.title = `${title} · ${AREAS[area].label} | إدارة PrimeView`; }, [loc.pathname, title, area]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // نقرة على إشعار واللوحة مفتوحة: إلى شاشته مع أحدث البيانات
  const reloadBiz = biz.reload;
  useEffect(() => {
    const on = (e: MessageEvent) => { if (e.data?.type === 'pv-open') { nav(`/${e.data.path || ''}`); reloadBiz(); } };
    navigator.serviceWorker?.addEventListener('message', on);
    return () => navigator.serviceWorker?.removeEventListener('message', on);
  }, [nav, reloadBiz]);

  async function out() {
    if (dirty.length && !await dialogs.confirm('لديك تغييرات غير محفوظة. تخرج دون حفظها؟', { ok: 'خروج دون حفظ' })) return;
    onSignOut();
  }

  return (
    <div className={`shell area-${area}${open ? ' side-open' : ''}`}>
      <aside className="side" aria-label="القائمة">
        <div className="side-head">
          <Link to="/" className="logo-link"><Logo size="sm" /></Link>
          <button className="icon-btn side-close" type="button" onClick={() => setOpen(false)} aria-label="إغلاق القائمة"><X size={18} /></button>
        </div>
        <div className="areas" role="tablist" aria-label="القسم">
          {(Object.keys(AREAS) as Area[]).map((a) => (
            <button key={a} type="button" role="tab" aria-selected={a === area} className={`area${a === area ? ' is-on' : ''}`} onClick={() => nav(AREAS[a].home)}>
              {a === 'company' ? <ViewMark size={26} /> : <CashMark size={26} />}
              <span>{AREAS[a].label}</span>
              {areaFresh[a] > 0 && <i className="dot num" title="طلبات جديدة">{areaFresh[a]}</i>}
            </button>
          ))}
        </div>
        <nav className="side-nav side-group">
          {AREAS[area].nav.map((n) => {
            const Icon = n.icon, count = n.badge ? fresh[n.badge] : 0;
            return (
              <NavLink key={n.to} to={n.to} end className={({ isActive }) => `side-link${isActive ? ' is-on' : ''}`}>
                <Icon size={18} aria-hidden /> <span>{n.label}</span>
                {count > 0 && <i className="dot num">{count}</i>}
              </NavLink>
            );
          })}
        </nav>
        <div className="side-foot">
          <a className="side-link" href={area === 'company' ? SITE_URL : PRIMECASH_URL} target="_blank" rel="noopener">
            <ExternalLink size={18} aria-hidden /> <span>{area === 'company' ? 'فتح موقع الشركة' : 'فتح برايم كاش'}</span>
          </a>
          <button className="side-link" type="button" onClick={out}><LogOut size={18} aria-hidden /> <span>خروج</span></button>
        </div>
        <Credit />
      </aside>
      <div className="side-overlay" onClick={() => setOpen(false)} aria-hidden />
      <div className="main">
        <header className="top">
          <button className="icon-btn burger" type="button" onClick={() => setOpen(true)} aria-label="فتح القائمة"><Menu size={20} /></button>
          {area === 'company' ? <ViewMark size={28} /> : <CashMark size={28} />}
          <h1 className="top-title">{AREAS[area].label}</h1>
          <span className="spacer" />
          <button className="icon-btn" type="button" onClick={toggle} aria-label="تبديل الوضع الليلي والنهاري">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
        </header>
        <main className="page">
          {contentError && <StateBox title="تعذّر تحميل المحتوى"><p>{contentError}</p><button className="btn" type="button" onClick={reloadContent}>إعادة المحاولة</button></StateBox>}
          {biz.error && <p className="banner is-bad" role="alert">{biz.error} <button className="btn btn-sm" type="button" onClick={biz.reload}>إعادة المحاولة</button></p>}
          <div key={loc.pathname} className="page-in"><Outlet /></div>
        </main>
        <SaveBar />
      </div>
    </div>
  );
}
