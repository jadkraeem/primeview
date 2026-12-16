// =========================================================
// عملاء برايم كاش: حالة الاشتراك، التجديد، نوع النشاط، والأدوات المفتوحة. الفروع تظهر تحت نشاطها الرئيسي.
// كل تغيير يُحفظ فوراً ويصل إلى العميل مباشرة.
// =========================================================
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CalendarClock, CalendarPlus, Copy, Eye, EyeOff, KeyRound, Wand2, CirclePause, CirclePlay, Palette, Type, RefreshCw, Search, SlidersHorizontal, Store } from 'lucide-react';
import { errText, sb } from '../lib/supabase';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../lib/config';
import { daysLeft, digits, fmtDay, periodLabel } from '../lib/format';
import { isSoon, KINDS, SOON_DAYS, useBusinessData, type Client } from '../lib/business';
import { useContent } from '../lib/content';
import { Modal, useDialogs } from '../ui/dialog';
import { PageHead, Seg } from '../ui/kit';
import { Spinner } from '../ui/states';
import { useToast } from '../ui/toast';

const STATE: Record<Client['state'], [string, string]> = { suspended: ['موقوف', 'is-bad'], active: ['فعّال', 'is-ok'], grace: ['فترة سماح', 'is-warn'], expired: ['مقفول', 'is-bad'], none: ['بلا اشتراك', 'is-bad'] };
type Filter = 'all' | 'active' | 'soon' | 'off';
const match = (c: Client, f: Filter) => f === 'all' || (f === 'active' ? c.state === 'active' : f === 'soon' ? isSoon(c) || c.state === 'grace' : c.state === 'expired' || c.state === 'none' || c.state === 'suspended');

export default function Clients() {
  const { clients, reload } = useBusinessData();
  const [params] = useSearchParams();
  const [filter, setFilter] = useState<Filter>(() => (params.get('f') as Filter) || 'all');
  const [q, setQ] = useState('');
  const [mods, setMods] = useState<Client | null>(null);
  const [endOf, setEndOf] = useState<Client | null>(null);
  const [passOf, setPassOf] = useState<Client | null>(null);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const hit = (clients || []).filter((c) => match(c, filter) && (!t || `${c.name} ${c.owner || ''} ${c.order_ref || ''} ${c.slug}`.toLowerCase().includes(t)));
    // الفرع بعد نشاطه الرئيسي مباشرة
    const ids = new Set(hit.map((c) => c.id));
    return hit.filter((c) => !c.parent_id || !ids.has(c.parent_id)).flatMap((c) => [c, ...hit.filter((b) => b.parent_id === c.id)]);
  }, [clients, filter, q]);
  const n = (f: Filter) => (clients || []).filter((c) => match(c, f)).length;

  return (
    <div>
      <PageHead title="العملاء والاشتراكات" sub="بعد انتهاء الاشتراك 7 أيام سماح، ثم تُقفل الأدوات وتبقى البيانات محفوظة.">
        <button className="btn btn-sm" type="button" onClick={reload}><RefreshCw size={15} /> تحديث</button>
      </PageHead>
      {!clients ? <Spinner /> : <>
        <div className="filters">
          <label className="search"><Search size={16} /><input className="input" type="search" placeholder="ابحث بالاسم أو البريد أو رقم الطلب" aria-label="بحث في العملاء" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <Seg label="تصفية العملاء" value={filter} onChange={setFilter} options={[['all', `الكل (${n('all')})`], ['active', `فعّال (${n('active')})`], ['soon', `قرب الانتهاء (${n('soon')})`], ['off', `مقفول (${n('off')})`]]} />
        </div>
        {!list.length
          ? <div className="state"><span className="state-ico"><Store size={26} /></span><h3>لا يوجد عملاء هنا</h3><p>{clients.length ? 'غيّر البحث أو التصفية.' : 'فعّل طلباً من «طلبات الاشتراك» وأرسل الرمز إلى العميل.'}</p></div>
          : <div className="cards">{list.map((c) => <ClientCard key={c.id} c={c} parent={clients.find((x) => x.id === c.parent_id)} onMods={() => setMods(c)} onEnd={() => setEndOf(c)} onPass={() => setPassOf(c)} />)}</div>}
      </>}
      {mods && <ModulesModal c={mods} onClose={() => setMods(null)} />}
      {endOf && <EndModal c={endOf} onClose={() => setEndOf(null)} />}
      {passOf && <PassModal c={passOf} onClose={() => setPassOf(null)} />}
    </div>
  );
}

function ClientCard({ c, parent, onMods, onEnd, onPass }: { c: Client; parent?: Client; onMods: () => void; onEnd: () => void; onPass: () => void }) {
  const { patchClient, reload } = useBusinessData();
  const { modules } = useContent();
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [label, tone] = STATE[c.state] || STATE.none, left = daysLeft(c.ends_at);
  const nameOf = (id: string) => modules.find((m) => m.id === id)?.name || id;

  async function renew(months: number) {
    if (!await dialogs.confirm(`تجديد «${c.name}» مدة ${periodLabel(months)}؟ تأكد من استلام الدفع. تُضاف المدة إلى تاريخ الانتهاء، أو من اليوم إذا كان منتهياً.`, { ok: 'تجديد', danger: false })) return;
    setBusy(true);
    const { error } = await sb.rpc('pv_renew_cafe', { p_cafe: c.id, p_months: months });
    setBusy(false);
    if (error) { toast(errText(error), true); return; }
    toast('تم التجديد ✓'); reload();
  }
  /** إيقاف: يُقفل الحساب فوراً وتُحفظ مدته المتبقية. استئناف: تعود المدة كما كانت */
  async function suspend(on: boolean) {
    const ok = await dialogs.confirm(on
      ? `إيقاف «${c.name}» الآن؟ يُقفل البرنامج والمنيو العام عنده فوراً (مع فروعه)، وتبقى بياناته كلها. تُحفظ مدته المتبقية ويمكنك الاستئناف في أي وقت.`
      : `استئناف «${c.name}»؟ يعود كل شيء إلى العمل، وتُعاد إليه مدته المتبقية${c.paused_days ? ` (${c.paused_days} ${c.paused_days === 1 ? 'يوم' : c.paused_days <= 10 ? 'أيام' : 'يوماً'})` : ''}.`,
      { ok: on ? 'إيقاف' : 'استئناف', danger: on });
    if (!ok) return;
    setBusy(true);
    const { error } = await sb.rpc('pv_suspend_cafe', { p_cafe: c.id, p_on: on });
    setBusy(false);
    if (error) { toast(errText(error), true); return; }
    toast(on ? `أُوقف «${c.name}» ✓` : `استؤنف «${c.name}» ✓`); reload();
  }
  /** فتح تغيير إضافي للون الهوية قبل انتهاء مدة الـ60 يوماً (خدمة مدفوعة 3$) */
  async function themeUnlock() {
    if (!await dialogs.confirm(`فتح تغيير إضافي للون هوية «${c.name}»؟ تأكد من استلام الدفع (3$). يستطيع العميل بعدها تغيير اللون مرة واحدة فوراً.`, { ok: 'فتح التغيير', danger: false })) return;
    setBusy(true);
    const { error } = await sb.rpc('pv_theme_unlock', { p_cafe: c.id });
    setBusy(false);
    if (error) { toast(errText(error), true); return; }
    toast(`فُتح تغيير لون إضافي لـ«${c.name}» ✓`);
  }
  /** فتح تغيير إضافي للاسم أو الشعار (يظهران في صفحة المنيو) قبل انتهاء الـ60 يوماً (3$) */
  async function identUnlock() {
    if (!await dialogs.confirm(`فتح تغيير إضافي لاسم «${c.name}» أو شعاره؟ تأكد من استلام الدفع (3$). يستطيع العميل بعدها تغيير الاسم أو الشعار مرة واحدة فوراً.`, { ok: 'فتح التغيير', danger: false })) return;
    setBusy(true);
    const { error } = await sb.rpc('pv_ident_unlock', { p_cafe: c.id });
    setBusy(false);
    if (error) { toast(errText(error), true); return; }
    toast(`فُتح تغيير إضافي للاسم أو الشعار لـ«${c.name}» ✓`);
  }
  async function kind(k: string) {
    setBusy(true);
    const { error } = await sb.rpc('pv_set_cafe_kind', { p_cafe: c.id, p_kind: k });
    setBusy(false);
    if (error) { toast(errText(error), true); return; }
    patchClient(c.id, { kind: k }); toast(`صار نوع «${c.name}»: ${KINDS[k]} ✓`);
  }
  return (
    <article className={`card rec${parent ? ' is-branch' : ''}`}>
      <div className="rec-head"><b>{c.name}</b>{parent && <span className="badge">فرع {parent.name}</span>}<span className="spacer" /><span className={`badge ${tone}`}>{label}</span></div>
      <p className="rec-meta">{c.owner && <span dir="ltr" className="ellip">{c.owner}</span>}{c.order_ref && <span className="num muted">{c.order_ref}</span>}</p>
      {c.state === 'suspended' ? <p className="tone-bad">موقوف منذ {fmtDay(c.suspended_at)} · تبقى له <b>{c.paused_days ?? 0} {c.paused_days === 1 ? 'يوم' : (c.paused_days ?? 0) <= 10 ? 'أيام' : 'يوماً'}</b> عند الاستئناف</p> : <p>ينتهي: <b>{fmtDay(c.ends_at)}</b>{c.state === 'active' && left <= SOON_DAYS && <span className="tone-warn"> · بقي {left} {left === 1 ? 'يوم' : left === 2 ? 'يومان' : left <= 10 ? 'أيام' : 'يوماً'}</span>}</p>}
      <ul className="tags">{Object.entries(c.modules).map(([id, q]) => <li key={id}>{nameOf(id)}{q > 1 ? ` × ${q}` : ''}</li>)}</ul>
      {!parent && <label className="field"><span>نوع النشاط</span><select className="input input-sm" disabled={busy} value={c.kind || 'cafe'} onChange={(e) => kind(e.target.value)}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
      <div className="row row-start">
        {c.state !== 'suspended' && [1, 3, 6, 12].map((m) => <button key={m} className="btn btn-sm" type="button" disabled={busy} onClick={() => renew(m)}><CalendarPlus size={15} /> {periodLabel(m)}</button>)}
        {c.state !== 'suspended' && <button className="btn btn-sm" type="button" disabled={busy} onClick={onEnd} title="تقديم أو تأخير تاريخ الانتهاء بحرية"><CalendarClock size={15} /> تعديل المدة</button>}
        {!parent && <button className="btn btn-sm" type="button" disabled={busy} onClick={onPass} title="تعيين كلمة سر جديدة لمالك الحساب"><KeyRound size={15} /> كلمة سر جديدة</button>}
        <button className="btn btn-sm" type="button" onClick={onMods}><SlidersHorizontal size={15} /> الأدوات</button>
        <button className="btn btn-sm" type="button" disabled={busy} onClick={themeUnlock} title="تغيير إضافي للون الهوية (3$)"><Palette size={15} /> فتح تغيير اللون</button>
        <button className="btn btn-sm" type="button" disabled={busy} onClick={identUnlock} title="تغيير إضافي للاسم أو الشعار (3$)"><Type size={15} /> فتح تغيير الاسم والشعار</button>
        {!parent && (c.state === 'suspended'
          ? <button className="btn btn-primary btn-sm" type="button" disabled={busy} onClick={() => suspend(false)}><CirclePlay size={15} /> استئناف</button>
          : <button className="btn btn-sm btn-ghost-danger" type="button" disabled={busy} onClick={() => suspend(true)}><CirclePause size={15} /> إيقاف</button>)}
      </div>
    </article>
  );
}

function ModulesModal({ c, onClose }: { c: Client; onClose: () => void }) {
  const { modules } = useContent();
  const { patchClient } = useBusinessData();
  const toast = useToast();
  const [sel, setSel] = useState<Record<string, number>>(() => ({ ...c.modules }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // أداة قديمة لم تعد في القائمتين: تبقى ظاهرة كي لا تُحذف من اشتراك العميل دون قصد
  const all = [...modules, ...Object.keys(c.modules).filter((id) => !modules.some((m) => m.id === id)).map((id) => ({ id, name: id, group: 'أخرى', max: 0 }))];
  async function save() {
    setBusy(true); setErr('');
    const { error } = await sb.rpc('pv_set_cafe_modules', { p_cafe: c.id, p_modules: sel });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    patchClient(c.id, { modules: sel }); toast('حُفظت الأدوات ✓'); onClose();
  }
  return (
    <Modal title={`أدوات «${c.name}»`} onClose={onClose} wide>
      <div className="form">
        <p className="muted">للترقية أو التخفيض. يصل التغيير إلى العميل فوراً، وبياناته لا تُحذف.</p>
        <div className="mod-pick">{all.map((m) => {
          const on = !!sel[m.id];
          return (
            <div key={m.id} className={`mod${on ? ' is-on' : ''}`}>
              <label className="check"><input type="checkbox" checked={on} onChange={() => setSel((s) => { const n = { ...s }; if (on) delete n[m.id]; else n[m.id] = 1; return n; })} /> {m.name}</label>
              {on && (m.max || 0) > 1 && <input className="input input-sm" inputMode="numeric" dir="ltr" aria-label={`عدد ${m.name}`} value={sel[m.id]} onChange={(e) => setSel((s) => ({ ...s, [m.id]: Math.min(m.max!, Math.max(1, Number(digits(e.target.value)) || 1)) }))} />}
            </div>
          );
        })}</div>
        {err && <p className="form-error" role="alert">{err}</p>}
        <div className="row row-start"><button className="btn btn-primary" type="button" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ الأدوات'}</button><button className="btn btn-ghost" type="button" onClick={onClose}>إلغاء</button></div>
      </div>
    </Modal>
  );
}

/** تعديل تاريخ انتهاء الاشتراك بحرية: تقديماً أو تأخيراً (مثلاً تجديد سنة يُعاد إلى شهر) */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function addMonths(base: string, m: number) { const d = new Date(`${base}T12:00:00`); d.setMonth(d.getMonth() + m); return ymd(d); }
function EndModal({ c, onClose }: { c: Client; onClose: () => void }) {
  const { reload } = useBusinessData();
  const toast = useToast();
  const cur = c.ends_at ? ymd(new Date(c.ends_at)) : ymd(new Date());
  const now = ymd(new Date());
  const [day, setDay] = useState(cur);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!day) { setErr('اختر تاريخاً.'); return; }
    setBusy(true); setErr('');
    // نهاية اليوم بتوقيت دمشق
    const { error } = await sb.rpc('pv_set_cafe_end', { p_cafe: c.id, p_ends: `${day}T23:59:00+03:00` });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    toast(`صار انتهاء «${c.name}»: ${fmtDay(`${day}T12:00:00`)} ✓`); reload(); onClose();
  }
  const quick: Array<[string, string]> = [
    ['− شهر', addMonths(cur, -1)], ['+ شهر', addMonths(cur, 1)],
    ['شهر من اليوم', addMonths(now, 1)], ['3 أشهر من اليوم', addMonths(now, 3)], ['سنة من اليوم', addMonths(now, 12)],
  ];
  return (
    <Modal title={`مدة اشتراك «${c.name}»`} onClose={onClose}>
      <div className="form">
        <p className="muted">الانتهاء الحالي: <b>{fmtDay(c.ends_at)}</b>. اختر التاريخ الجديد، أبعد أو أقرب، مثلاً لإعادة تجديد سنة إلى شهر. يصل التغيير إلى العميل فوراً.</p>
        <div className="row row-start">{quick.map(([l, d]) => <button key={l} className={`btn btn-sm${day === d ? ' btn-primary' : ''}`} type="button" onClick={() => setDay(d)}>{l}</button>)}</div>
        <label className="field"><span>تاريخ الانتهاء الجديد</span><input className="input" type="date" dir="ltr" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        {day && day < now && <p className="tone-warn">هذا التاريخ مضى: سيدخل الحساب فترة السماح أو يُقفل.</p>}
        {err && <p className="form-error" role="alert">{err}</p>}
        <div className="row row-start"><button className="btn btn-primary" type="button" disabled={busy || day === cur} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ التاريخ'}</button><button className="btn btn-ghost" type="button" onClick={onClose}>إلغاء</button></div>
      </div>
    </Modal>
  );
}

/** كلمة سر جديدة لمالك الحساب: كلمة السر الحالية لا يمكن عرضها لأنها محفوظة مشفّرة، فنعيّن واحدة جديدة تعطيها للعميل */
const ALPHA = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newPassword(): string {
  const b = crypto.getRandomValues(new Uint32Array(10));
  const p = Array.from(b, (n) => ALPHA[n % ALPHA.length]).join('');
  return /\d/.test(p) && /[a-z]/i.test(p) ? p : newPassword();
}
function PassModal({ c, onClose }: { c: Client; onClose: () => void }) {
  const toast = useToast();
  const dialogs = useDialogs();
  const [pw, setPw] = useState(newPassword);
  const [show, setShow] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  async function save() {
    if (pw.length < 8 || !/\d/.test(pw) || !/[A-Za-z\u0600-\u06FF]/.test(pw)) { setErr('8 أحرف على الأقل، فيها حروف وأرقام.'); return; }
    if (!await dialogs.confirm(`تغيير كلمة سر مالك «${c.name}»؟ كلمة السر القديمة تتوقف فوراً، فأرسل الجديدة إلى العميل مباشرة.`, { ok: 'تغيير كلمة السر', danger: true })) return;
    setBusy(true); setErr('');
    try {
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-password`, {
        method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session?.access_token || ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cafe: c.id, password: pw }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) { setErr(out.error || 'تعذّر تغيير كلمة السر. حاول مرة أخرى.'); return; }
      setDone(out.email || c.owner || ''); toast('تم تعيين كلمة السر ✓');
    } catch { setErr('تعذّر الاتصال. تأكد من الإنترنت وحاول مرة أخرى.'); }
    finally { setBusy(false); }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(`البريد: ${done}\nكلمة السر: ${pw}`); toast('نُسخت بيانات الدخول ✓'); } catch { toast('تعذّر النسخ. انسخها يدوياً.', true); } };
  return (
    <Modal title={`كلمة سر جديدة — «${c.name}»`} onClose={onClose}>
      <div className="form">
        {done !== null ? <>
          <p>تم. أرسل إلى العميل بيانات الدخول هذه:</p>
          <p className="rec-note"><span dir="ltr">{done}</span><br /><b dir="ltr" className="num">{pw}</b></p>
          <p className="muted small">لا تُحفظ كلمة السر في أي مكان بعد إغلاق هذه النافذة. ويستطيع العميل تغييرها لاحقاً من «الإعدادات ← الحساب».</p>
          <div className="row row-start"><button className="btn btn-primary" type="button" onClick={copy}><Copy size={15} /> نسخ بيانات الدخول</button><button className="btn btn-ghost" type="button" onClick={onClose}>إغلاق</button></div>
        </> : <>
          <p className="muted">كلمة السر الحالية لا يمكن عرضها لأحد، لأنها محفوظة مشفّرة. عيّن كلمة سر جديدة لمالك الحساب{c.owner ? <> (<span dir="ltr">{c.owner}</span>)</> : null}، ثم أرسلها إلى العميل.</p>
          <label className="field"><span>كلمة السر الجديدة</span>
            <span className="row">
              <input className="input" dir="ltr" type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={72} value={pw} onChange={(e) => setPw(e.target.value)} style={{ flex: 1 }} />
              <button className="btn btn-sm btn-ghost" type="button" onClick={() => setShow(!show)} aria-label={show ? 'إخفاء' : 'إظهار'}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
              <button className="btn btn-sm" type="button" onClick={() => setPw(newPassword())}><Wand2 size={15} /> اقتراح</button>
            </span>
          </label>
          {err && <p className="form-error" role="alert">{err}</p>}
          <div className="row row-start"><button className="btn btn-primary" type="button" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'تعيين كلمة السر'}</button><button className="btn btn-ghost" type="button" onClick={onClose}>إلغاء</button></div>
        </>}
      </div>
    </Modal>
  );
}
