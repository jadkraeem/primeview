// =========================================================
// حسابات برايم كاش التجريبية: بريد وكلمة مرور جاهزان، ومدة يحددها المدير، ثم يُقفل الحساب وحده (بلا أيام سماح).
// الإنشاء وكلمة المرور من الدالة الطرفية trial-account، وتغيير المدة والتحويل إلى اشتراك من دوال القاعدة (pv_0039).
// =========================================================
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CircleStop, Clock, Copy, KeyRound, MessageCircle, RefreshCw, ShoppingCart, TimerReset, UserPlus } from 'lucide-react';
import { PRIMECASH_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../lib/config';
import { errText, sb } from '../lib/supabase';
import { digits, fmtDateTime } from '../lib/format';
import { KINDS, useBusinessData, type Client } from '../lib/business';
import { useContent } from '../lib/content';
import { Modal, useDialogs } from '../ui/dialog';
import { PageHead, Seg } from '../ui/kit';
import { Spinner } from '../ui/states';
import { useToast } from '../ui/toast';

interface Access { email: string; password: string; name: string; ends_at: string | null }
const DAY = 1440, MAX = 90 * DAY;
const PRESETS: Array<[number, string]> = [[60, 'ساعة'], [180, '3 ساعات'], [DAY, 'يوم'], [3 * DAY, '3 أيام'], [7 * DAY, 'أسبوع'], [30 * DAY, '30 يوماً']];
const UNITS: Array<[string, string]> = [['1', 'دقيقة'], ['60', 'ساعة'], ['1440', 'يوم']];

const part = (n: number, one: string, two: string, few: string, many: string) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
/** «بقي 3 أيام و5 ساعات» */
function leftText(end: string | null, now: number) {
  const m = Math.ceil((new Date(end || 0).getTime() - now) / 60000);
  if (m <= 0) return '';
  const d = Math.floor(m / DAY), h = Math.floor((m % DAY) / 60), mi = m % 60;
  const p = [d && part(d, 'يوم', 'يومان', 'أيام', 'يوماً'), h && part(h, 'ساعة', 'ساعتان', 'ساعات', 'ساعة'), !d && mi && part(mi, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة')].filter(Boolean);
  return `بقي ${p.join(' و')}`;
}

async function callTrial(body: Record<string, unknown>) {
  const { data: { session } } = await sb.auth.getSession();
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/trial-account`, {
      method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session?.access_token || ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new Error('تعذّر الاتصال. تأكد من الإنترنت وحاول مرة أخرى.'); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.password) throw new Error(out.error || 'تعذّر تنفيذ الطلب. حاول مرة أخرى.');
  return out as { email: string; password: string; ends_at?: string };
}

/** المدة: أزرار جاهزة أو رقم ووحدة. القيمة بالدقائق، وnull إن كانت غير صالحة */
function Duration({ value, onChange }: { value: number | null; onChange: (m: number | null) => void }) {
  const [custom, setCustom] = useState(false);
  const [n, setN] = useState('2');
  const [unit, setUnit] = useState('1440');
  const apply = (raw: string, u: string) => { setN(raw); setUnit(u); const m = Number(raw) * Number(u); onChange(m >= 10 && m <= MAX ? m : null); };
  return (
    <div className="field"><span>مدة التجربة</span>
      <div className="chips">
        {PRESETS.map(([m, l]) => <button key={m} type="button" className={`chip${!custom && value === m ? ' is-on' : ''}`} aria-pressed={!custom && value === m} onClick={() => { setCustom(false); onChange(m); }}>{l}</button>)}
        <button type="button" className={`chip${custom ? ' is-on' : ''}`} aria-pressed={custom} onClick={() => { setCustom(true); apply(n, unit); }}>مدة أخرى</button>
      </div>
      {custom && (
        <div className="dur">
          <input className={`input${value === null ? ' is-bad' : ''}`} inputMode="numeric" dir="ltr" aria-label="العدد" autoFocus value={n} onChange={(e) => apply(digits(e.target.value).slice(0, 6), unit)} />
          <Seg label="الوحدة" value={unit} onChange={(u) => apply(n, u)} options={UNITS} />
        </div>
      )}
      {value === null && <small className="tone-bad">من 10 دقائق إلى 90 يوماً.</small>}
    </div>
  );
}

export default function Trials() {
  const { trials, reload } = useBusinessData();
  const [form, setForm] = useState(false);
  const [access, setAccess] = useState<Access | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(t); }, []);
  const live = (trials || []).filter((c) => new Date(c.ends_at || 0).getTime() > now).length;
  return (
    <div>
      <PageHead title="الحسابات التجريبية" sub="حساب جاهز تعطيه لعميل محتمل، ويُقفل وحده عند انتهاء المدة التي تحددها.">
        <button className="btn btn-sm" type="button" onClick={reload}><RefreshCw size={15} /> تحديث</button>
        <button className="btn btn-primary btn-sm" type="button" onClick={() => setForm(true)}><UserPlus size={16} /> حساب تجريبي جديد</button>
      </PageHead>
      {!trials ? <Spinner /> : !trials.length ? (
        <div className="state"><span className="state-ico"><Clock size={26} /></span><h3>لا توجد حسابات تجريبية</h3><p>أنشئ حساباً، ثم أرسل بريده وكلمة مروره إلى العميل على واتساب.</p></div>
      ) : <>
        <p className="muted small trials-count">يعمل الآن: <b className="num">{live}</b> من <b className="num">{trials.length}</b></p>
        <div className="cards">{trials.filter((c) => !c.parent_id).sort((a, b) => (b.created_at > a.created_at ? 1 : -1)).map((c) => <TrialCard key={c.id} c={c} now={now} onAccess={setAccess} />)}</div>
      </>}
      {form && <CreateModal onClose={() => setForm(false)} onDone={(a) => { setForm(false); setAccess(a); reload(); }} />}
      {access && <AccessModal a={access} onClose={() => setAccess(null)} />}
    </div>
  );
}

function CreateModal({ onClose, onDone }: { onClose: () => void; onDone: (a: Access) => void }) {
  const { content } = useContent();
  const addons = useMemo(() => ((content?.primecash as { addons?: unknown } | undefined)?.addons || []) as Array<{ id: string; name: string; kinds: string[]; requires?: string[] }>, [content]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('cafe');
  const list = addons.filter((a) => a.kinds?.includes(kind));
  const [off, setOff] = useState<string[]>([]);   // ما أطفأه المدير. الافتراضي: كل أدوات النوع
  const [minutes, setMinutes] = useState<number | null>(3 * DAY);
  const [sample, setSample] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // إطفاء أداة يطفئ ما يعتمد عليها، وتشغيلها يشغّل ما تحتاجه
  const flip = (id: string) => setOff((o) => {
    const s = new Set(o);
    const down = (x: string) => { s.add(x); list.forEach((a) => { if (!s.has(a.id) && a.requires?.includes(x)) down(a.id); }); };
    const up = (x: string) => { s.delete(x); list.find((a) => a.id === x)?.requires?.forEach((r) => { if (s.has(r)) up(r); }); };
    if (s.has(id)) up(id); else down(id);
    return [...s];
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const mods = Object.fromEntries(list.filter((a) => !off.includes(a.id)).map((a) => [a.id, 1]));
    if (name.trim().length < 2) { setErr('اكتب اسم النشاط أو العميل.'); return; }
    if (minutes === null) { setErr('حدّد مدة من 10 دقائق إلى 90 يوماً.'); return; }
    if (!Object.keys(mods).length) { setErr('اختر أداة واحدة على الأقل.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await callTrial({ action: 'create', name: name.trim(), kind, modules: mods, minutes, sample });
      onDone({ email: r.email, password: r.password, name: name.trim(), ends_at: r.ends_at || null });
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }
  return (
    <Modal title="حساب تجريبي جديد" onClose={onClose} wide>
      <form className="form" onSubmit={submit} noValidate>
        <div className="fields">
          <label className="field"><span>اسم النشاط أو العميل</span><input className="input" maxLength={80} placeholder="مثلاً: مقهى الشرفة" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span>نوع النشاط</span><select className="input" value={kind} onChange={(e) => { setKind(e.target.value); setOff([]); }}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <Duration value={minutes} onChange={setMinutes} />
        <div className="field"><span>الأدوات المفتوحة</span>
          <div className="chips">{list.map((a) => { const on = !off.includes(a.id); return <button key={a.id} type="button" className={`chip${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => flip(a.id)}>{a.name}</button>; })}</div>
        </div>
        <label className="check"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /> إضافة أصناف وأسعار للتجربة، كي لا يُفتح البرنامج فارغاً</label>
        {err && <p className="form-error" role="alert">{err}</p>}
        <div className="row row-start"><button className="btn btn-primary" type="submit" disabled={busy}><UserPlus size={16} /> {busy ? 'جارٍ الإنشاء…' : 'إنشاء الحساب'}</button><button className="btn btn-ghost" type="button" onClick={onClose}>إلغاء</button></div>
      </form>
    </Modal>
  );
}

function AccessModal({ a, onClose }: { a: Access; onClose: () => void }) {
  const toast = useToast();
  const msg = `حسابك التجريبي في برايم كاش جاهز (${a.name}):\n\nالرابط: ${PRIMECASH_URL}\nالبريد: ${a.email}\nكلمة المرور: ${a.password}${a.ends_at ? `\n\nينتهي: ${fmtDateTime(a.ends_at)}` : ''}`;
  const copy = async (t: string, ok: string) => { try { await navigator.clipboard.writeText(t); toast(ok); } catch { toast('انسخ النص يدوياً.', true); } };
  return (
    <Modal title="بيانات الدخول" onClose={onClose}>
      <div className="form">
        <dl className="access">
          <div><dt>البريد</dt><dd dir="ltr">{a.email}</dd><button className="icon-btn icon-btn-sm" type="button" aria-label="نسخ البريد" onClick={() => copy(a.email, 'نُسخ البريد ✓')}><Copy size={15} /></button></div>
          <div><dt>كلمة المرور</dt><dd dir="ltr">{a.password}</dd><button className="icon-btn icon-btn-sm" type="button" aria-label="نسخ كلمة المرور" onClick={() => copy(a.password, 'نُسخت كلمة المرور ✓')}><Copy size={15} /></button></div>
          {a.ends_at && <div><dt>ينتهي</dt><dd>{fmtDateTime(a.ends_at)}</dd></div>}
        </dl>
        <p className="banner is-warn">أرسلها الآن: لا تظهر كلمة المرور مرة أخرى. إن ضاعت فأصدر كلمة جديدة من بطاقة الحساب.</p>
        <div className="row row-start">
          <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener"><MessageCircle size={16} /> إرسال على واتساب</a>
          <button className="btn" type="button" onClick={() => copy(msg, 'نُسخت الرسالة ✓')}><Copy size={16} /> نسخ الرسالة</button>
        </div>
      </div>
    </Modal>
  );
}

function TrialCard({ c, now, onAccess }: { c: Client; now: number; onAccess: (a: Access) => void }) {
  const { patchClient, patchOrder, trialOrders, reload } = useBusinessData();
  const lead = trialOrders.find((o) => o.ref === c.order_ref), phone = digits(lead?.phone);
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [box, setBox] = useState<'time' | 'buy' | null>(null);
  const left = leftText(c.ends_at, now);

  /** من بدأ بنفسه: فتح محادثته يعني أننا تواصلنا معه */
  async function contacted() {
    if (!lead || lead.status !== 'new') return;
    const { error } = await sb.from('pv_orders').update({ status: 'contacted' }).eq('id', lead.id);
    if (!error) patchOrder(lead.id, { status: 'contacted' });
  }
  async function setTime(minutes: number) {
    setBusy(true);
    const { data, error } = await sb.rpc('pv_trial_set', { p_cafe: c.id, p_minutes: minutes });
    setBusy(false);
    if (error) { toast(errText(error), true); return; }
    patchClient(c.id, { ends_at: data as string, state: minutes ? 'active' : 'expired' });
    toast(minutes ? 'تغيّرت المدة ✓' : 'أُوقف الحساب ✓'); setBox(null);
  }
  async function password() {
    if (!await dialogs.confirm(`إصدار كلمة مرور جديدة لـ«${c.name}»؟ تبطل الكلمة القديمة.`, { ok: 'إصدار', danger: false })) return;
    setBusy(true);
    try { const r = await callTrial({ action: 'password', cafe: c.id }); onAccess({ email: r.email, password: r.password, name: c.name, ends_at: left ? c.ends_at : null }); } catch (e) { toast((e as Error).message, true); }
    setBusy(false);
  }
  return (
    <article className={`card rec${lead?.status === 'new' ? ' is-new' : ''}`}>
      <div className="rec-head"><b>{c.name}</b><span className="spacer" />{lead?.status === 'new' && <span className="badge is-gold">لم تتواصل معه</span>}<span className={`badge ${left ? 'is-ok' : 'is-bad'}`}>{left ? 'يعمل' : 'انتهى'}</span></div>
      <p className="rec-meta"><span className="badge">{KINDS[c.kind || 'cafe']}</span><span dir="ltr" className="ellip">{c.owner}</span></p>
      <p>{left ? <><b>{left}</b> <span className="muted">· حتى {fmtDateTime(c.ends_at!)}</span></> : <span className="muted">انتهى {fmtDateTime(c.ends_at!)}</span>}</p>
      {lead && <p className="rec-note">بدأ التجربة بنفسه: <b>{lead.name || 'بيانات محذوفة'}</b></p>}
      <div className="row row-start">
        {phone && <a className="btn btn-primary btn-sm" href={`https://wa.me/${phone.startsWith('09') ? `963${phone.slice(1)}` : phone.replace(/^00/, '')}`} target="_blank" rel="noopener" onClick={contacted}><MessageCircle size={15} /> <span dir="ltr">{lead!.phone}</span></a>}
        <button className="btn btn-sm" type="button" disabled={busy} onClick={() => setBox('time')}><TimerReset size={15} /> {left ? 'تغيير المدة' : 'تشغيل من جديد'}</button>
        {!lead && <button className="btn btn-sm" type="button" disabled={busy} onClick={password}><KeyRound size={15} /> كلمة مرور جديدة</button>}
        <button className="btn btn-sm" type="button" disabled={busy} onClick={() => setBox('buy')}><ShoppingCart size={15} /> تحويل إلى اشتراك</button>
        {left && <button className="btn btn-sm" type="button" disabled={busy} onClick={async () => { if (await dialogs.confirm(`إيقاف «${c.name}» الآن؟ يُقفل فوراً، وتبقى بياناته ويمكنك تشغيله من جديد.`, { ok: 'إيقاف' })) setTime(0); }}><CircleStop size={15} /> إيقاف</button>}
      </div>
      {box === 'time' && <TimeModal name={c.name} busy={busy} onClose={() => setBox(null)} onSave={setTime} />}
      {box === 'buy' && <BuyModal c={c} onClose={() => setBox(null)} onDone={() => { setBox(null); reload(); }} />}
    </article>
  );
}

function TimeModal({ name, busy, onClose, onSave }: { name: string; busy: boolean; onClose: () => void; onSave: (m: number) => void }) {
  const [m, setM] = useState<number | null>(DAY);
  return (
    <Modal title={`مدة «${name}»`} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (m) onSave(m); }}>
        <p className="muted">تُحسب المدة الجديدة من الآن.</p>
        <Duration value={m} onChange={setM} />
        <button className="btn btn-primary" type="submit" disabled={busy || m === null}>حفظ المدة</button>
      </form>
    </Modal>
  );
}

function BuyModal({ c, onClose, onDone }: { c: Client; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [months, setMonths] = useState('1');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const { error } = await sb.rpc('pv_renew_cafe', { p_cafe: c.id, p_months: Number(months) });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    toast(`صار «${c.name}» اشتراكاً مدفوعاً ✓ تجده في «العملاء والاشتراكات».`); onDone();
  }
  return (
    <Modal title={`تحويل «${c.name}» إلى اشتراك`} onClose={onClose}>
      <div className="form">
        <p className="muted">تأكد من استلام الدفع أولاً. تبقى بياناته وبريده وكلمة مروره كما هي، وتبدأ المدة من الآن.</p>
        <label className="field"><span>مدة الاشتراك</span><select className="input" value={months} onChange={(e) => setMonths(e.target.value)}><option value="1">شهر</option><option value="3">3 أشهر</option><option value="6">6 أشهر</option><option value="12">سنة</option></select></label>
        {err && <p className="form-error" role="alert">{err}</p>}
        <button className="btn btn-primary" type="button" disabled={busy} onClick={go}>{busy ? 'جارٍ التحويل…' : 'تحويل إلى اشتراك'}</button>
      </div>
    </Modal>
  );
}
