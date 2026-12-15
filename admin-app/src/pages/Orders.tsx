// =========================================================
// الطلبات: «طلبات التصميم» من حاسبة موقع الشركة، و«طلبات الاشتراك» من صفحة برايم كاش. الشاشة واحدة والقائمتان منفصلتان.
// تغيير الحالة أو الملاحظة يُحفظ فوراً. التفعيل يصدر رمزاً يظهر مرة واحدة (القاعدة تحفظ بصمته فقط).
// =========================================================
import { useMemo, useState } from 'react';
import { Copy, Inbox, KeyRound, MessageCircle, RefreshCw } from 'lucide-react';
import { PRIMECASH_URL } from '../lib/config';
import { errText, sb } from '../lib/supabase';
import { digits, fmtDateTime, periodLabel } from '../lib/format';
import { KINDS, STATUS, useBusinessData, type Order } from '../lib/business';
import { getAt, useContent, type Module } from '../lib/content';
import { Modal } from '../ui/dialog';
import { PageHead, Seg } from '../ui/kit';
import { Spinner } from '../ui/states';
import { useToast } from '../ui/toast';

type Filter = 'open' | 'won' | 'lost' | 'all';
const FILTER: Array<[Filter, string]> = [['open', 'قيد المتابعة'], ['won', 'تم الاتفاق'], ['lost', 'لم يكتمل'], ['all', 'الكل']];
const match = (o: Order, f: Filter) => f === 'all' || (f === 'open' ? o.status === 'new' || o.status === 'contacted' : o.status === f);

export default function Orders({ area }: { area: 'company' | 'primecash' }) {
  const { orders, companyOrders, cashOrders, reload } = useBusinessData();
  const { content } = useContent();
  const [filter, setFilter] = useState<Filter>('open');
  const [act, setAct] = useState<Order | null>(null);
  const list = area === 'company' ? companyOrders : cashOrders;
  const shown = list.filter((o) => match(o, filter));
  // التفعيل ينشئ اشتراكاً في برايم كاش: نعرضه فقط إذا كان في الطلب أداة من أدواته
  const cashIds = useMemo(() => new Set(((getAt(content || {}, ['primecash', 'addons']) || []) as unknown as Module[]).map((m) => m.id)), [content]);
  const canActivate = (o: Order) => o.status !== 'lost' && (area === 'primecash' || (o.items || []).some((i) => i.id && cashIds.has(i.id)));

  return (
    <div>
      <PageHead title={area === 'company' ? 'طلبات التصميم' : 'طلبات الاشتراك'}
        sub={area === 'company' ? 'ما يرسله الزوار من «صمّم باقتك» في موقع الشركة.' : 'ما يرسله أصحاب الأعمال من صفحة طلب برايم كاش.'}>
        <button className="btn btn-sm" type="button" onClick={reload}><RefreshCw size={15} /> تحديث</button>
      </PageHead>
      {!orders ? <Spinner /> : <>
        <div className="filters"><Seg label="تصفية الطلبات" value={filter} onChange={setFilter} options={FILTER.map(([k, l]) => { const n = list.filter((o) => match(o, k)).length; return [k, n ? `${l} (${n})` : l]; })} /></div>
        {!shown.length
          ? <div className="state"><span className="state-ico"><Inbox size={26} /></span><h3>لا توجد طلبات هنا</h3><p>{filter === 'open' ? 'يظهر هنا كل طلب جديد فور وصوله.' : 'غيّر التصفية لترى بقية الطلبات.'}</p></div>
          : <div className="cards">{shown.map((o) => <OrderCard key={o.id} o={o} onActivate={canActivate(o) ? () => setAct(o) : undefined} />)}</div>}
      </>}
      {act && <ActivateModal order={act} onClose={() => setAct(null)} />}
    </div>
  );
}

function OrderCard({ o, onActivate }: { o: Order; onActivate?: () => void }) {
  const { patchOrder } = useBusinessData();
  const toast = useToast();
  const [note, setNote] = useState(o.admin_note || '');
  const phone = digits(o.phone);
  async function save(p: { status?: string; admin_note?: string }) {
    const { data, error } = await sb.from('pv_orders').update(p).eq('id', o.id).select('id');
    if (error || !data?.length) { toast(error ? errText(error) : 'لم يُحفظ: انتهت جلسة الإدارة.', true); return; }
    patchOrder(o.id, p); toast('تم الحفظ ✓');
  }
  return (
    <article className={`card rec${o.status === 'new' ? ' is-new' : ''}`}>
      <div className="rec-head"><b>{o.name || <span className="muted">بيانات محذوفة</span>}</b>{o.status === 'new' && <span className="badge is-ok">جديد</span>}<span className="spacer" /><small className="muted num">{o.ref}</small></div>
      <p className="rec-meta">{o.business && <span>{o.business}</span>}{o.kind && <span className="badge">{KINDS[o.kind] || o.kind}</span>}<span className="muted">{fmtDateTime(o.created_at)}</span></p>
      <ul className="tags">{(o.items || []).map((i, n) => <li key={n}>{i.name}{i.qty > 1 ? ` × ${i.qty}` : ''}</li>)}</ul>
      <p>شهرياً <b className="money">${o.monthly}</b> · تجهيز <b className="money">${o.setup}</b>{o.months ? <> · المدة: <b>{periodLabel(o.months)}</b>{o.months > 1 && o.period_total != null && <> بـ<b className="money">${o.period_total}</b></>}</> : null}</p>
      {o.note && <p className="rec-note">«{o.note}»</p>}
      <div className="fields">
        <label className="field"><span>الحالة</span><select className="input input-sm" value={o.status} onChange={(e) => save({ status: e.target.value })}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field"><span>ملاحظتك الداخلية</span><input className="input input-sm" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note.trim() !== (o.admin_note || '')) save({ admin_note: note.trim() }); }} /></label>
      </div>
      <div className="row row-start">
        {phone ? <a className="btn btn-sm" href={`https://wa.me/${phone}`} target="_blank" rel="noopener"><MessageCircle size={15} /> <span dir="ltr">{o.phone}</span></a> : <small className="muted">حُذف الاسم والرقم تلقائياً بعد مرور سنة.</small>}
        {onActivate && <button className="btn btn-primary btn-sm" type="button" onClick={onActivate}><KeyRound size={15} /> تفعيل وإصدار رمز</button>}
      </div>
    </article>
  );
}

function ActivateModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const { patchOrder } = useBusinessData();
  const toast = useToast();
  const [months, setMonths] = useState(String(order.months || 12));
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setErr('');
    const { data, error } = await sb.rpc('pv_activate_order', { p_order: order.id, p_months: Number(months) });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    setCode((data as { code: string }).code);
    patchOrder(order.id, { status: 'won' });
  }
  const phone = digits(order.phone);
  const msg = `أهلاً ${order.name || ''}،\nتم تفعيل اشتراكك في برايم كاش ✓\n\n1) افتح الرابط: ${PRIMECASH_URL}activate\n2) أدخل الرمز: ${code}\n3) اكتب اسم نشاطك وأنشئ حسابك.\n\nالرمز صالح 30 يوماً ولمرة واحدة.`;
  if (code) {
    return (
      <Modal title="رمز التفعيل جاهز" onClose={onClose}>
        <div className="form">
          <p className="code-big num">{code}</p>
          <p className="banner is-warn">انسخه الآن: يظهر مرة واحدة فقط. إذا ضاع ففعّل الطلب من جديد، فيبطل الرمز القديم.</p>
          <div className="row row-start">
            {phone && <a className="btn btn-primary" href={`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener"><MessageCircle size={16} /> إرسال على واتساب</a>}
            <button className="btn" type="button" onClick={async () => { try { await navigator.clipboard.writeText(msg); toast('نُسخت الرسالة مع الرمز ✓'); } catch { toast('انسخ الرمز يدوياً.', true); } }}><Copy size={16} /> نسخ الرسالة</button>
          </div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={`تفعيل اشتراك ${order.name || order.ref}`} onClose={onClose}>
      <div className="form">
        <p className="muted">تأكد من استلام الدفع أولاً. يفتح الرمز: {(order.items || []).map((i) => i.name).join('، ')}.</p>
        <label className="field"><span>مدة الاشتراك</span>
          <select className="input" value={months} onChange={(e) => setMonths(e.target.value)}>{[...new Set([1, 2, 3, 6, 12, 24, order.months || 12])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{periodLabel(m)}{m === order.months ? ' (اختيار العميل)' : ''}</option>)}</select></label>
        {err && <p className="form-error" role="alert">{err}</p>}
        <button className="btn btn-primary" type="button" disabled={busy} onClick={go}><KeyRound size={16} /> {busy ? 'جارٍ الإصدار…' : 'إصدار الرمز'}</button>
      </div>
    </Modal>
  );
}
