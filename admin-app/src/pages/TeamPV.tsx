// =========================================================
// «برايم تيم» داخل إدارة برايم فيو:
//  - فريق برايم فيو نفسه: دعوة موظف برمز ورابط، جدول الدوام، الإيقاف والإزالة.
//  - كل الفرق: متابعة فرق كل المشاريع (في الدوام الآن، المتأخرون اليوم، الموقوفون).
// الصلاحية تُفحص في القاعدة: private.team_admin يعطي مدير برايم فيو (MFA) صلاحية المالك على فريق الشركة فقط.
// =========================================================
import { useCallback, useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { BellRing, Clock, Copy, MessageCircle, Send, Timer, Trash2, UserCog, UserPlus, Users } from 'lucide-react';
import { errText, sb } from '../lib/supabase';
import { Modal, useDialogs } from '../ui/dialog';
import { Spinner } from '../ui/states';
import { useToast } from '../ui/toast';

export const TEAM_URL = 'https://jadkraeem.github.io/primeteam/';
type Schedule = Record<string, Array<[string, string]>>;
interface Person {
  user_id: string; name: string; role: string; phone: string | null; email: string | null; job: string | null;
  tools: string[] | null; schedule: Schedule; enforce: boolean; suspended: boolean; clocked_in: string | null;
  devices: number; mine: boolean; can_edit: boolean;
}
interface Invite { id: number; name: string; role: string; job: string | null; expires_at: string }
export interface TeamRow {
  id: string; name: string; kind: string; brand_color: string | null; logo_url: string | null; company: boolean;
  project: string | null; staff: number; on_now: number; late_today: number; suspended: number; invites: number;
}
interface PeopleRow { user_id: string; name: string; role: string; job: string | null; suspended: boolean; clocked_in: string | null; late_today: boolean; has_schedule: boolean; devices: number; last_seen: string | null }

const ROLE: Record<string, string> = {
  owner: 'المالك', manager: 'مدير', cashier: 'كاشير', kitchen: 'مطبخ', waiter: 'كرسون', captain: 'كابتن الصالة',
  charcoal: 'مسؤول الأراكيل', hall: 'كرسون وأراكيل', dish: 'مجلى', worker: 'موظف',
};
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEK = [6, 0, 1, 2, 3, 4, 5];   // الأسبوع يبدأ بالسبت
const tFmt = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', hour: 'numeric', minute: '2-digit' });
const dtFmt = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const fmtTime = (t: string) => tFmt.format(new Date(t));

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(errText(error));
  return data as T;
}

function Qr({ text }: { text: string }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, 'M'); q.addData(text, 'Byte'); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { n: n + 8, d };
  }, [text]);
  return (
    <svg className="team-qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label="رمز QR لرابط الدعوة" shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#ffffff" /><path d={d} fill="#111111" />
    </svg>
  );
}

function ScheduleEdit({ value, onChange }: { value: Schedule; onChange: (s: Schedule) => void }) {
  const set = (d: number, r: [string, string] | null) => { const s = { ...value }; if (r) s[d] = [r]; else delete s[d]; onChange(s); };
  return (
    <ul className="pv-sched">
      {WEEK.map((d) => {
        const r = value[d]?.[0];
        return (
          <li key={d}>
            <label className="pv-check"><input type="checkbox" checked={!!r} onChange={() => set(d, r ? null : ['09:00', '17:00'])} /> {DAYS[d]}</label>
            {r ? <span className="pv-times">
              <input type="time" className="input num" value={r[0]} aria-label={`بداية دوام ${DAYS[d]}`} onChange={(e) => set(d, [e.target.value, r[1]])} />
              <span>إلى</span>
              <input type="time" className="input num" value={r[1]} aria-label={`نهاية دوام ${DAYS[d]}`} onChange={(e) => set(d, [r[0], e.target.value])} />
            </span> : <em className="muted small">عطلة</em>}
          </li>
        );
      })}
    </ul>
  );
}

// ---------- دعوة موظف ----------
function InviteModal({ cafe, onClose, onDone }: { cafe: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [job, setJob] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ code: string; expires_at: string } | null>(null);
  async function create() {
    if (name.trim().length < 2) { toast('اكتب اسم الموظف.', true); return; }
    setBusy(true);
    try {
      setMade(await rpc('team_invite_create', { p_cafe: cafe, p_name: name.trim(), p_role: 'worker', p_job: job.trim(), p_tools: null, p_schedule: {}, p_enforce: false }));
      onDone();
    } catch (e) { toast((e as Error).message, true); }
    setBusy(false);
  }
  if (made) {
    const code = `${made.code.slice(0, 4)}-${made.code.slice(4)}`;
    const url = `${TEAM_URL}join?c=${made.code}`;
    const msg = `أهلاً ${name.trim()}، هذه دعوتك للانضمام إلى فريق برايم فيو عبر تطبيق برايم تيم.\nافتح الرابط وسجّل برقمك ورمز سري تختاره:\n${url}\nرمز الدعوة: ${code} (صالح 48 ساعة ولمرة واحدة)`;
    return (
      <Modal title="الدعوة جاهزة" onClose={onClose}>
        <div className="pv-invite-done">
          <Qr text={url} />
          <div className="pv-code num" dir="ltr">{code}</div>
          <p className="muted small">صالحة حتى {dtFmt.format(new Date(made.expires_at))}، ولمرة واحدة. يمسح الموظف الرمز أو يفتح الرابط.</p>
          <div className="row">
            <a className="btn btn-primary btn-sm" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} aria-hidden /> إرسال واتساب</a>
            <button className="btn btn-sm" type="button" onClick={() => navigator.clipboard.writeText(msg).then(() => toast('نُسخت الدعوة.'), () => toast('تعذّر النسخ.', true))}><Copy size={14} aria-hidden /> نسخ الدعوة</button>
          </div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="دعوة موظف إلى فريق برايم فيو" onClose={onClose}>
      <div className="fields">
        <label className="field"><span>اسم الموظف</span><input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
        <label className="field"><span>عمله (اختياري)</span><input className="input" maxLength={40} placeholder="مثل: مصمم واجهات، دعم العملاء" value={job} onChange={(e) => setJob(e.target.value)} /></label>
      </div>
      <p className="muted small">يُضبط جدول الدوام بعد انضمامه، من بطاقته في هذه الصفحة.</p>
      <div className="row row-start">
        <button className="btn btn-primary" type="button" onClick={create} disabled={busy}><Send size={16} aria-hidden /> {busy ? 'لحظة…' : 'إنشاء الدعوة'}</button>
        <button className="btn btn-ghost" type="button" onClick={onClose}>إلغاء</button>
      </div>
    </Modal>
  );
}

// ---------- بطاقة موظف ----------
function PersonModal({ cafe, p, onClose, onDone }: { cafe: string; p: Person; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { confirm } = useDialogs();
  const [job, setJob] = useState(p.job || '');
  const [sched, setSched] = useState<Schedule>(p.schedule || {});
  const [enforce, setEnforce] = useState(p.enforce);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, ok: string, close = false) => {
    setBusy(true);
    try { await fn(); toast(ok); onDone(); if (close) onClose(); } catch (e) { toast((e as Error).message, true); }
    setBusy(false);
  };
  const save = () => act(() => rpc('team_save', { p_cafe: cafe, p_user: p.user_id, p_role: p.role, p_job: job.trim(), p_tools: p.tools, p_schedule: sched, p_enforce: enforce && Object.keys(sched).length > 0 }), 'تم الحفظ.', true);
  const remove = async () => {
    if (await confirm(`إزالة ${p.name} من فريق برايم فيو؟ لن يستطيع الدخول إلى هذا الفريق بعدها.`, { ok: 'إزالة' }))
      act(() => rpc('team_remove', { p_cafe: cafe, p_user: p.user_id }), 'أُزيل من الفريق.', true);
  };
  return (
    <Modal title={p.name} onClose={onClose} wide>
      <p className="muted small">{ROLE[p.role] || p.role}{p.phone ? ` · ${p.phone}` : p.email ? ` · ${p.email}` : ''} · {p.devices ? `${p.devices} جهاز مفعّل للإشعارات` : 'لم يفعّل الإشعارات بعد'}</p>
      <div className="row row-start">
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => act(() => rpc('team_override', { p_cafe: cafe, p_user: p.user_id, p_hours: 2 }), 'سُمح له بالعمل ساعتين خارج الدوام.')}><Timer size={14} aria-hidden /> سماح ساعتين</button>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => act(async () => { const r = await rpc<{ devices?: number }>('team_push_test', { p_cafe: cafe, p_user: p.user_id }); if (!r?.devices) throw new Error('لا جهاز مفعّل لديه. اطلب منه تفعيل الإشعارات من التطبيق.'); }, 'أُرسل تنبيه تجريبي.')}><BellRing size={14} aria-hidden /> تنبيه تجريبي</button>
      </div>
      <div className="fields">
        <label className="field"><span>عمله</span><input className="input" maxLength={40} value={job} onChange={(e) => setJob(e.target.value)} /></label>
        <div className="field"><span>جدول الدوام</span><ScheduleEdit value={sched} onChange={setSched} /></div>
        <label className="pv-check"><input type="checkbox" checked={enforce} onChange={(e) => setEnforce(e.target.checked)} disabled={!Object.keys(sched).length} /> قفل أدوات العمل خارج الدوام</label>
      </div>
      <div className="row row-start">
        <button className="btn btn-primary" type="button" onClick={save} disabled={busy}>{busy ? 'لحظة…' : 'حفظ'}</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => act(() => rpc('team_suspend', { p_cafe: cafe, p_user: p.user_id, p_on: !p.suspended }), p.suspended ? 'أُعيد تفعيل الحساب.' : 'أُوقف الحساب.', true)} disabled={busy}>{p.suspended ? 'إعادة التفعيل' : 'إيقاف مؤقت'}</button>
        <button className="btn btn-danger btn-sm" type="button" onClick={remove} disabled={busy}><Trash2 size={14} aria-hidden /> إزالة من الفريق</button>
      </div>
    </Modal>
  );
}

// ---------- فريق برايم فيو ----------
export function CompanyTeam({ cafe }: { cafe: string }) {
  const toast = useToast();
  const [data, setData] = useState<{ people: Person[]; invites: Invite[] } | null>(null);
  const [err, setErr] = useState('');
  const [inv, setInv] = useState(false);
  const [sel, setSel] = useState<Person | null>(null);
  const load = useCallback(() => rpc<{ people: Person[]; invites: Invite[] }>('team_list', { p_cafe: cafe }).then((d) => { setData(d); setErr(''); }, (e) => setErr((e as Error).message)), [cafe]);
  useEffect(() => { load(); }, [load]);
  const people = data?.people.filter((p) => !p.mine) ?? [];
  const onNow = people.filter((p) => p.clocked_in).length;
  const revoke = (i: Invite) => rpc('team_invite_revoke', { p_cafe: cafe, p_id: i.id }).then(() => { toast('أُلغيت الدعوة.'); load(); }, (e) => toast((e as Error).message, true));

  return (
    <div className="pv-team">
      <div className="row">
        <div className="chips" aria-label="ملخص الفريق">
          <span className="badge">{people.length} في الفريق</span>
          <span className="badge is-ok">{onNow} في الدوام الآن</span>
          <span className="badge">{data?.invites.length ?? 0} دعوات قائمة</span>
        </div>
        <button className="btn btn-primary btn-sm" type="button" onClick={() => setInv(true)}><UserPlus size={14} aria-hidden /> دعوة موظف</button>
      </div>
      {err && <p className="banner is-warn">{err}</p>}
      {!data ? !err && <Spinner /> : !people.length ? <p className="empty">لا موظفين بعد. ابدأ بدعوة أول موظف، فيدخل من تطبيق برايم تيم برقمه ورمز سري.</p> : (
        <ul className="pv-people">
          {people.map((p) => (
            <li key={p.user_id}>
              <button className="card pv-person" type="button" onClick={() => p.can_edit ? setSel(p) : toast('لا يمكن تعديل هذا الحساب.')}>
                <span className="pv-avatar" aria-hidden>{p.name.trim().charAt(0)}</span>
                <span className="pv-person-main"><b>{p.name}</b><small className="muted">{p.job || ROLE[p.role] || p.role}</small></span>
                <span className={`badge ${p.suspended ? 'is-bad' : p.clocked_in ? 'is-ok' : ''}`}>{p.suspended ? 'موقوف' : p.clocked_in ? `منذ ${fmtTime(p.clocked_in)}` : 'خارج الدوام'}</span>
                {p.can_edit && <UserCog size={16} className="muted" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!!data?.invites.length && (
        <section className="card pv-invites">
          <h3>دعوات لم تُستعمل</h3>
          <ul>
            {data.invites.map((i) => (
              <li key={i.id}>
                <span><b>{i.name}</b> <small className="muted">· تنتهي {dtFmt.format(new Date(i.expires_at))}</small></span>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => revoke(i)}>إلغاء</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {inv && <InviteModal cafe={cafe} onClose={() => setInv(false)} onDone={load} />}
      {sel && <PersonModal cafe={cafe} p={sel} onClose={() => setSel(null)} onDone={load} />}
    </div>
  );
}

// ---------- كل الفرق ----------
function PeopleModal({ t, onClose }: { t: TeamRow; onClose: () => void }) {
  const [list, setList] = useState<PeopleRow[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { rpc<PeopleRow[]>('pv_team_people', { p_cafe: t.id }).then(setList, (e) => setErr((e as Error).message)); }, [t.id]);
  return (
    <Modal title={`فريق ${t.name}`} onClose={onClose} wide>
      {err && <p className="banner is-warn">{err}</p>}
      {!list ? !err && <Spinner /> : !list.length ? <p className="empty">لا أحد في هذا الفريق بعد.</p> : (
        <ul className="pv-people-list">
          {list.map((p) => (
            <li key={p.user_id}>
              <span className="pv-person-main"><b>{p.name}</b><small className="muted">{ROLE[p.role] || p.role}{p.job ? ` · ${p.job}` : ''}{p.has_schedule ? '' : ' · بلا جدول دوام'}</small></span>
              <span className="chips">
                {p.late_today && <span className="badge is-warn"><Clock size={12} aria-hidden /> متأخر اليوم</span>}
                <span className={`badge ${p.suspended ? 'is-bad' : p.clocked_in ? 'is-ok' : ''}`}>{p.suspended ? 'موقوف' : p.clocked_in ? `في الدوام منذ ${fmtTime(p.clocked_in)}` : 'خارج الدوام'}</span>
                {!p.devices && <span className="badge">بلا إشعارات</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">آخر ظهور وأرقام الهواتف لا تظهر هنا حفاظاً على خصوصية موظفي كل مشروع.</p>
    </Modal>
  );
}

export function AllTeams({ list, err }: { list: TeamRow[] | null; err: string }) {
  const [sel, setSel] = useState<TeamRow | null>(null);
  const sum = (k: 'staff' | 'on_now' | 'late_today' | 'suspended') => (list ?? []).reduce((a, t) => a + t[k], 0);
  return (
    <div className="pv-team">
      {err && <p className="banner is-warn">{err}</p>}
      {!list ? !err && <Spinner /> : <>
        <div className="chips" aria-label="ملخص كل الفرق">
          <span className="badge">{list.length} فرق</span>
          <span className="badge">{sum('staff')} موظف</span>
          <span className="badge is-ok">{sum('on_now')} في الدوام الآن</span>
          <span className={`badge ${sum('late_today') ? 'is-warn' : ''}`}>{sum('late_today')} متأخر اليوم</span>
          {!!sum('suspended') && <span className="badge is-bad">{sum('suspended')} موقوف</span>}
        </div>
        <div className="card-grid">
          {list.map((t) => (
            <button key={t.id} type="button" className="card proj-card pv-team-card" onClick={() => setSel(t)}>
              <header><span className="proj-dot" style={{ background: t.brand_color || 'var(--muted)' }} aria-hidden /><b>{t.name}</b>{t.company ? <span className="badge is-gold">الشركة</span> : t.project ? <code dir="ltr">{t.project}</code> : null}</header>
              <p className="muted small"><Users size={14} aria-hidden /> {t.staff} في الفريق · {t.on_now} في الدوام الآن</p>
              <span className="chips">
                {t.late_today > 0 && <span className="badge is-warn">{t.late_today} متأخر اليوم</span>}
                {t.suspended > 0 && <span className="badge is-bad">{t.suspended} موقوف</span>}
                {t.invites > 0 && <span className="badge">{t.invites} دعوات قائمة</span>}
              </span>
            </button>
          ))}
        </div>
        <p className="muted small">المتأخر: من لم يسجّل حضوره بعد 15 دقيقة من بداية دوامه اليوم.</p>
      </>}
      {sel && <PeopleModal t={sel} onClose={() => setSel(null)} />}
    </div>
  );
}
