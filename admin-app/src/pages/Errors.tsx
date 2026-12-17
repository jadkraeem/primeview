// =========================================================
// تنبيهات الأخطاء (pv_0088): كل خطأ يقع عند عملاء برايم كاش أو زبائنهم أو موظفيهم يصل هنا تلقائياً.
// الأخطاء المتشابهة في سجل واحد بعدد المرات والمحلات المتأثرة. خطأ جديد (أو عاد بعد الحل) = إشعار فوري.
// =========================================================
import { useCallback, useEffect, useState } from 'react';
import { Bug, CircleCheck, Code, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { errText, sb } from '../lib/supabase';
import { fmtDateTime, fmtNum } from '../lib/format';
import { useBusinessData } from '../lib/business';
import { PageHead, Seg } from '../ui/kit';
import { Spinner } from '../ui/states';
import { useDialogs } from '../ui/dialog';
import { useToast } from '../ui/toast';

interface ErrorRow {
  sig: string; app: 'cash' | 'staff' | 'menu' | 'team' | 'admin'; message: string; source: string | null; stack: string | null;
  page: string | null; ua: string | null; first_at: string; last_at: string; hits: number; resolved_at: string | null;
  cafes: Array<{ id: string; name: string; slug: string }>;
}
const APP: Record<ErrorRow['app'], string> = { cash: 'برايم كاش', staff: 'تطبيق الموظفين', menu: 'منيو الزبائن', team: 'برايم تيم', admin: 'لوحة الإدارة' };
type Tab = 'open' | 'done';

/** جهاز المستخدم بكلمات بسيطة من بصمة المتصفح */
function device(ua: string | null) {
  if (!ua) return '';
  const os = /iPhone|iPad/.test(ua) ? 'آيفون' : /Android/.test(ua) ? 'أندرويد' : /Windows/.test(ua) ? 'ويندوز' : /Mac OS/.test(ua) ? 'ماك' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ');
}
const times = (n: number) => (n === 1 ? 'مرة واحدة' : n === 2 ? 'مرتان' : n <= 10 ? `${fmtNum(n)} مرات` : `${fmtNum(n)} مرة`);

export default function Errors() {
  const toast = useToast();
  const dialogs = useDialogs();
  const { reload: reloadBiz } = useBusinessData();
  const [tab, setTab] = useState<Tab>('open');
  const [list, setList] = useState<ErrorRow[] | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr('');
    const { data, error } = await sb.rpc('pv_errors_list', { p_open: tab === 'open' });
    if (error) { setErr(errText(error)); setList([]); return; }
    setList(data as ErrorRow[]);
  }, [tab]);
  useEffect(() => { setList(null); load(); }, [load]);

  async function resolve(e: ErrorRow, on: boolean) {
    const { error } = await sb.rpc('pv_error_resolve', { p_sig: e.sig, p_on: on });
    if (error) { toast(errText(error), true); return; }
    setList((l) => (l || []).filter((x) => x.sig !== e.sig));
    toast(on ? 'نُقل إلى «تم الحل». إن عاد الخطأ يصلك إشعار من جديد.' : 'أُعيد إلى الأخطاء المفتوحة');
    reloadBiz();
  }
  async function clear() {
    if (!await dialogs.confirm('حذف كل الأخطاء التي تم حلها نهائياً؟ الأخطاء المفتوحة تبقى كما هي.', { ok: 'حذف المحلولة', danger: true })) return;
    const { data, error } = await sb.rpc('pv_errors_clear');
    if (error) { toast(errText(error), true); return; }
    toast(`حُذف ${fmtNum(Number(data) || 0)} سجل`);
    load();
  }

  return (
    <div>
      <PageHead title="تنبيهات الأخطاء" sub="أي خطأ يقع عند عملائك أو زبائنهم أو موظفيهم يصل هنا تلقائياً، ويصلك إشعار فوري بكل خطأ جديد.">
        <button className="btn btn-sm" type="button" onClick={load}><RefreshCw size={15} /> تحديث</button>
        {tab === 'done' && !!list?.length && <button className="btn btn-sm btn-ghost" type="button" onClick={clear}><Trash2 size={15} /> حذف المحلولة</button>}
      </PageHead>
      <div className="filters">
        <Seg label="الحالة" value={tab} onChange={setTab} options={[['open', 'مفتوحة'], ['done', 'تم الحل']]} />
      </div>
      {err && <p className="form-error" role="alert">{err}</p>}
      {!list ? <Spinner /> : !list.length
        ? <div className="state"><span className="state-ico"><Bug size={26} /></span><h3>{tab === 'open' ? 'لا توجد أخطاء مفتوحة' : 'لا توجد أخطاء محلولة'}</h3><p>{tab === 'open' ? 'كل شيء يعمل كما ينبغي. عند وقوع أي خطأ يظهر هنا ويصلك إشعار.' : 'الأخطاء التي تضغط عليها «تم الحل» تظهر هنا.'}</p></div>
        : <div className="cards">{list.map((e) => (
          <article key={e.sig} className={`card rec${!e.resolved_at ? ' is-new' : ''}`}>
            <div className="rec-head">
              <b>{APP[e.app]}</b>
              <span className="badge is-bad num">{times(e.hits)}</span>
              {e.cafes.length > 0 && <span className="badge">{e.cafes.length === 1 ? e.cafes[0].name : `${fmtNum(e.cafes.length)} محلات`}</span>}
            </div>
            <p className="rec-note err-msg" dir="auto">{e.message}</p>
            <p className="rec-meta muted">
              <span>أول مرة: {fmtDateTime(e.first_at)}</span>
              <span>آخر مرة: {fmtDateTime(e.last_at)}</span>
              {e.page && <span dir="ltr" className="ellip">{e.page}</span>}
              {device(e.ua) && <span>{device(e.ua)}</span>}
            </p>
            {e.cafes.length > 1 && <p className="rec-meta muted"><span>المحلات: {e.cafes.map((c) => c.name).join('، ')}</span></p>}
            <div className="row row-start">
              {(e.stack || e.source) && <button className="btn btn-sm" type="button" aria-expanded={open === e.sig} onClick={() => setOpen(open === e.sig ? null : e.sig)}><Code size={15} /> {open === e.sig ? 'إخفاء التفاصيل' : 'التفاصيل التقنية'}</button>}
              {e.resolved_at
                ? <button className="btn btn-sm btn-ghost" type="button" onClick={() => resolve(e, false)}><Undo2 size={15} /> إعادة فتح</button>
                : <button className="btn btn-primary btn-sm" type="button" onClick={() => resolve(e, true)}><CircleCheck size={15} /> تم الحل</button>}
            </div>
            {open === e.sig && <pre className="err-stack" dir="ltr">{[e.source, e.stack].filter(Boolean).join('\n\n')}</pre>}
          </article>
        ))}</div>}
    </div>
  );
}
