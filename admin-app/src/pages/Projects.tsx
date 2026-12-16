// =========================================================
// «المشاريع الخاصة» (pv_0082): كل مشروع تبنيه PrimeView بقاعدة مستقلة (مثل ديلي دوز) يُدار فريقه
// من تطبيق الفريق الموحّد ‎/primecash/staff/. هنا: تسجيل المشروع (رابط تطبيقه ودالة الجسر في قاعدته)،
// ورمز دعوة لمالكه (لمرة واحدة، 48 ساعة): يدخل به تطبيق الفريق ثم يدعو موظفيه بنفسه.
// =========================================================
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, KeyRound, MessageCircle, Pencil, Plus, Users } from 'lucide-react';
import { PRIMECASH_URL } from '../lib/config';
import { errText, sb } from '../lib/supabase';
import { fmtDateTime } from '../lib/format';
import { Modal } from '../ui/dialog';
import { PageHead } from '../ui/kit';
import { Spinner } from '../ui/states';
import { useToast } from '../ui/toast';

interface Project { cafe_id: string; name: string; project: string; app_url: string; bridge_url: string; brand_color: string; owners: string[]; staff: number; created_at: string }
const STAFF_URL = `${PRIMECASH_URL}staff/`;

function ProjectForm({ p, onClose, onDone }: { p: Project | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: p?.name || '', project: p?.project || '', app_url: p?.app_url || 'https://jadkraeem.github.io/', bridge_url: p?.bridge_url || 'https://', color: p?.brand_color || '#0e9f6e' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!/^[a-z0-9-]{2,30}$/.test(f.project)) { setErr('معرّف المشروع: حروف إنجليزية صغيرة وأرقام وشرطة (مثل dailydose).'); return; }
    if (!/^https:\/\/.+\/$/.test(f.app_url)) { setErr('رابط التطبيق يبدأ بـ https:// وينتهي بـ /'); return; }
    if (!/^https:\/\/.+/.test(f.bridge_url)) { setErr('رابط دالة الجسر يبدأ بـ https://'); return; }
    setBusy(true);
    const { error } = await sb.rpc('pv_project_save', { p_name: f.name.trim(), p_project: f.project, p_app_url: f.app_url.trim(), p_bridge_url: f.bridge_url.trim(), p_color: f.color });
    setBusy(false);
    if (error) setErr(errText(error)); else onDone();
  }
  return (
    <Modal title={p ? `تعديل ${p.name}` : 'مشروع خاص جديد'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <label className="field"><span>اسم المشروع</span><input className="input" maxLength={60} value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></label>
        <label className="field"><span>المعرّف (لا يتغير بعد الحفظ)</span><input className="input" dir="ltr" maxLength={30} value={f.project} disabled={!!p} onChange={(e) => set('project', e.target.value.toLowerCase())} placeholder="dailydose" /></label>
        <label className="field"><span>رابط تطبيق المشروع</span><input className="input" dir="ltr" value={f.app_url} onChange={(e) => set('app_url', e.target.value)} /></label>
        <label className="field"><span>رابط دالة الجسر في قاعدة المشروع</span><input className="input" dir="ltr" value={f.bridge_url} onChange={(e) => set('bridge_url', e.target.value)} placeholder="https://xxxx.supabase.co/functions/v1/team-bridge" /></label>
        <label className="field"><span>لون الهوية</span><input className="input" type="color" value={f.color} onChange={(e) => set('color', e.target.value)} /></label>
        {err && <p className="form-error" role="alert">{err}</p>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
      </form>
    </Modal>
  );
}

function OwnerInvite({ p, onClose }: { p: Project; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [out, setOut] = useState<{ code: string; expires_at: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await sb.rpc('pv_project_owner_invite', { p_cafe: p.cafe_id, p_name: name.trim() });
    setBusy(false);
    if (error) setErr(errText(error)); else setOut(data as { code: string; expires_at: string });
  }
  const link = out ? `${STAFF_URL}join?c=${out.code}` : '';
  const msg = out ? `أهلاً ${name.trim()}، هذا رمز إدارة فريق «${p.name}» في تطبيق الفريق من برايم فيو.\nالرمز: ${out.code}\nافتح الرابط وسجّل برقم جوالك واختر رمزاً سرياً: ${link}\nبعدها تدعو موظفيك من «الفريق والدوام». الرمز لمرة واحدة وصالح 48 ساعة.` : '';
  return (
    <Modal title={`رمز مالك ${p.name}`} onClose={onClose}>
      {!out ? (
        <form className="form" onSubmit={submit} noValidate>
          <p className="muted">يدخل المالك بهذا الرمز إلى تطبيق الفريق، فيصبح مدير فريق المشروع: يدعو الموظفين ويحدد أدوارهم ودوامهم.</p>
          <label className="field"><span>اسم المالك</span><input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
          {err && <p className="form-error" role="alert">{err}</p>}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}><KeyRound size={16} /> {busy ? 'جارٍ الإنشاء…' : 'إنشاء الرمز'}</button>
        </form>
      ) : (
        <div className="form">
          <p className="code-big num" dir="ltr">{out.code}</p>
          <p className="muted small">صالح حتى {fmtDateTime(out.expires_at)}، ولمرة واحدة.</p>
          <div className="row">
            <button className="btn" type="button" onClick={() => { void navigator.clipboard?.writeText(msg); toast('نُسخت الرسالة'); }}><Copy size={16} /> نسخ الرسالة</button>
            <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> إرسال بالواتساب</a>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function Projects() {
  const [list, setList] = useState<Project[] | null>(null);
  const [err, setErr] = useState('');
  const [modal, setModal] = useState<null | { k: 'form'; p: Project | null } | { k: 'owner'; p: Project }>(null);
  const toast = useToast();
  const load = useCallback(async () => {
    const { data, error } = await sb.rpc('pv_projects');
    if (error) setErr(errText(error)); else { setErr(''); setList(data as Project[]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div>
      <PageHead title="المشاريع الخاصة وفِرقها" sub="كل مشروع تبنيه برايم فيو بقاعدة مستقلة يُدار فريقه من تطبيق الفريق الموحّد: دعوات، أدوار، دوام، حضور، وإيقاف فوري.">
        <button className="btn btn-primary" type="button" onClick={() => setModal({ k: 'form', p: null })}><Plus size={16} /> مشروع</button>
      </PageHead>
      {err && <p className="banner is-warn">{err}</p>}
      {!list ? !err && <Spinner /> : !list.length ? <p className="empty">لا توجد مشاريع خاصة بعد.</p> : (
        <div className="card-grid">
          {list.map((p) => (
            <article key={p.cafe_id} className="card proj-card">
              <header><span className="proj-dot" style={{ background: p.brand_color }} aria-hidden /><b>{p.name}</b><code dir="ltr">{p.project}</code></header>
              <p className="muted small"><Users size={14} aria-hidden /> {p.staff} في الفريق · المالك: {p.owners.length ? p.owners.join('، ') : 'لم ينضم بعد'}</p>
              <p className="muted small" dir="ltr">{p.app_url}</p>
              <div className="row row-start">
                <button className="btn btn-sm" type="button" onClick={() => setModal({ k: 'owner', p })}><KeyRound size={14} /> رمز للمالك</button>
                <button className="btn btn-sm btn-ghost" type="button" onClick={() => setModal({ k: 'form', p })}><Pencil size={14} /> تعديل</button>
              </div>
            </article>
          ))}
        </div>
      )}
      <section className="card proj-how">
        <h3>إضافة مشروع جديد إلى تطبيق الفريق</h3>
        <ol>
          <li>انسخ دالة الجسر <code dir="ltr">team-bridge</code> من مشروع ديلي دوز إلى قاعدة المشروع الجديد، وعدّل فيها المعرّف وأدوار المشروع وصفحاته.</li>
          <li>سجّل المشروع هنا برابط تطبيقه ورابط الدالة.</li>
          <li>أنشئ رمزاً للمالك وأرسله له. ينضم من تطبيق الفريق ثم يدعو موظفيه.</li>
        </ol>
      </section>
      {modal?.k === 'form' && <ProjectForm p={modal.p} onClose={() => setModal(null)} onDone={() => { setModal(null); toast('حُفظ المشروع'); load(); }} />}
      {modal?.k === 'owner' && <OwnerInvite p={modal.p} onClose={() => { setModal(null); load(); }} />}
    </div>
  );
}
