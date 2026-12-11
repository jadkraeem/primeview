// النظرة العامة: واحدة للشركة (مع باب إلى برايم كاش)، وواحدة لبرايم كاش
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { isSoon, KINDS, useBusinessData, type Client } from '../lib/business';
import { daysLeft, fmtDateTime, fmtDay } from '../lib/format';
import { CashMark } from '../ui/brand';
import { PageHead, Stat } from '../ui/kit';
import { PushBox } from '../ui/PushBox';
import { Spinner } from '../ui/states';

const isNew = (o: { status: string }) => o.status === 'new';

export function CompanyOverview() {
  const { orders, clients, companyOrders, cashOrders } = useBusinessData();
  const fresh = companyOrders.filter(isNew).length, cashNew = cashOrders.filter(isNew).length;
  const open = companyOrders.filter((o) => o.status === 'new' || o.status === 'contacted');
  const main = (clients || []).filter((c) => !c.parent_id);
  return (
    <div>
      <PageHead title="نظرة عامة" sub="شركة PrimeView: التصميم والمواقع والتطبيقات." />
      {!orders ? <Spinner /> : <>
        <div className="kpis">
          <Stat label="طلبات تصميم جديدة" value={fresh} to="/company/orders" tone={fresh ? 'brand' : undefined} />
          <Stat label="قيد المتابعة" value={open.length} to="/company/orders" />
          <Stat label="تم الاتفاق" value={companyOrders.filter((o) => o.status === 'won').length} to="/company/orders" tone="ok" />
        </div>
        <Link className="card product" to="/primecash">
          <CashMark size={52} />
          <span className="product-text"><b>برايم كاش</b><small className="muted">منتج الشركة: نظام البيع والمحاسبة بالاشتراك</small></span>
          <span className="product-nums">
            <span><b className="num">{main.filter((c) => c.state === 'active').length}</b><small className="muted">اشتراك فعّال</small></span>
            <span><b className="num">{cashNew}</b><small className="muted">طلب جديد</small></span>
          </span>
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <PushBox />
        <section className="section">
          <h3>آخر طلبات التصميم</h3>
          {!open.length ? <p className="empty">لا توجد طلبات قيد المتابعة.</p> : (
            <ul className="mini">{open.slice(0, 5).map((o) => <li key={o.id}><Link to="/company/orders"><b>{o.name || 'بيانات محذوفة'}</b><span className="muted">{o.business}</span><span className="spacer" /><small className="muted">{fmtDateTime(o.created_at)}</small></Link></li>)}</ul>
          )}
        </section>
      </>}
    </div>
  );
}

export function CashOverview() {
  const { clients, trials, cashOrders } = useBusinessData();
  if (!clients) return <><PageHead title="نظرة عامة" /><Spinner /></>;
  const fresh = cashOrders.filter(isNew).length;
  const due = clients.filter((c) => isSoon(c) || c.state === 'grace').sort((a, b) => daysLeft(a.ends_at) - daysLeft(b.ends_at));
  const off = clients.filter((c) => c.state === 'expired' || c.state === 'none').length;
  const byKind = Object.entries(clients.filter((c) => !c.parent_id).reduce<Record<string, number>>((t, c) => { const k = c.kind || 'cafe'; t[k] = (t[k] || 0) + 1; return t; }, {}));
  return (
    <div>
      <PageHead title="نظرة عامة" sub="برايم كاش: الاشتراكات والطلبات." />
      <div className="kpis">
        <Stat label="اشتراكات فعّالة" value={clients.filter((c) => c.state === 'active').length} to="/primecash/clients" tone="ok" />
        <Stat label="تحتاج تجديداً قريباً" value={due.length} to="/primecash/clients?f=soon" tone={due.length ? 'warn' : undefined} />
        <Stat label="مقفولة" value={off} to="/primecash/clients?f=off" tone={off ? 'bad' : undefined} />
        <Stat label="حسابات تجريبية تعمل" value={(trials || []).filter((c) => c.state === 'active' && !c.parent_id).length} to="/primecash/trials" />
        <Stat label="طلبات جديدة" value={fresh} to="/primecash/orders" tone={fresh ? 'brand' : undefined} />
      </div>
      <PushBox />
      <section className="section">
        <h3>تجديدات قريبة</h3>
        {!due.length ? <p className="empty">لا يوجد اشتراك ينتهي قريباً.</p> : (
          <ul className="mini">{due.map((c: Client) => <li key={c.id}><Link to="/primecash/clients?f=soon"><b>{c.name}</b><span className={`badge ${c.state === 'grace' ? 'is-bad' : 'is-warn'}`}>{c.state === 'grace' ? 'فترة سماح' : `بقي ${daysLeft(c.ends_at)}`}</span><span className="spacer" /><small className="muted">{fmtDay(c.ends_at)}</small></Link></li>)}</ul>
        )}
      </section>
      {byKind.length > 0 && <section className="section"><h3>العملاء حسب النشاط</h3><ul className="tags">{byKind.map(([k, n]) => <li key={k}>{KINDS[k] || k}: <b className="num">{n}</b></li>)}</ul></section>}
    </div>
  );
}
