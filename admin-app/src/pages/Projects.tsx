// =========================================================
// «برايم تيم» — تطبيق فريق العمل الموحّد لكل مشاريع برايم فيو (https://jadkraeem.github.io/primeteam/).
// هنا: بطاقة التطبيق، وفريق برايم فيو نفسه، ومتابعة كل الفرق، والمشاريع الخاصة المربوطة (مثل ديلي دوز).
// الربط يتم برمجياً عند بناء كل مشروع، ومدير المشروع يدخل الفريق من زر «فريق العمل» في نظامه — بلا رموز من هنا.
// =========================================================
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Copy, Download, ExternalLink, Smartphone, Users } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { errText, sb } from '../lib/supabase';
import { PageHead, Seg } from '../ui/kit';
import { AllTeams, CompanyTeam, type TeamRow } from './TeamPV';
import { Spinner } from '../ui/states';
import { useToast } from '../ui/toast';

interface Project { cafe_id: string; name: string; project: string; app_url: string; bridge_url: string; brand_color: string; owners: string[]; staff: number; created_at: string }
export const TEAM_APP_NAME = 'برايم تيم';
const STAFF_URL = 'https://jadkraeem.github.io/primeteam/';   // تطبيق مستقل (مستودع primeteam)

/** رمز QR كمسار SVG واحد (خلفية بيضاء دائماً كي يُمسح في الوضعين) */
function QrSvg({ text, label }: { text: string; label: string }) {
  const { n, d } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text, 'Byte'); qr.make();
    const count = qr.getModuleCount();
    let path = '';
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { n: count + 8, d: path };
  }, [text]);
  return (
    <svg className="team-qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#ffffff" />
      <path d={d} fill="#111111" />
    </svg>
  );
}

function downloadQr(text: string) {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte'); qr.make();
  const n = qr.getModuleCount(), cell = 16, size = (n + 8) * cell;
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#111111';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + 4) * cell, (r + 4) * cell, cell, cell);
  cv.toBlob((b) => {
    if (!b) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = 'prime-team-qr.png';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}

function AppCard() {
  const toast = useToast();
  return (
    <section className="card team-app">
      <QrSvg text={STAFF_URL} label={`رمز QR لتنزيل ${TEAM_APP_NAME}`} />
      <div className="team-app-body">
        <h3><Smartphone size={18} aria-hidden /> {TEAM_APP_NAME} — تطبيق فريق العمل</h3>
        <p className="muted">تطبيق واحد لكل موظف في أي مشروع من برايم فيو: الدخول بالجوال أو البريد مع رمز سري، الدوام والحضور، الأدوات المسموحة، وإشعارات فورية.</p>
        <ol className="muted small team-app-steps">
          <li>يمسح الموظف الرمز أو يفتح الرابط من جواله.</li>
          <li>يضغط «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية» من قائمة المتصفح.</li>
          <li>يسمح بالإشعارات عند أول دخول، فتصله التنبيهات والتطبيق مغلق.</li>
        </ol>
        <p className="team-app-url" dir="ltr"><code>{STAFF_URL}</code></p>
        <div className="row row-start">
          <a className="btn btn-primary btn-sm" href={STAFF_URL} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> فتح التطبيق</a>
          <button className="btn btn-sm" type="button" onClick={() => { void navigator.clipboard?.writeText(STAFF_URL); toast('نُسخ الرابط'); }}><Copy size={14} /> نسخ الرابط</button>
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => downloadQr(STAFF_URL)}><Download size={14} /> تنزيل رمز QR</button>
        </div>
      </div>
    </section>
  );
}

type Tab = 'mine' | 'all' | 'linked';
export default function Projects() {
  const [tab, setTab] = useState<Tab>('mine');
  const [list, setList] = useState<Project[] | null>(null);
  const [err, setErr] = useState('');
  const [teams, setTeams] = useState<TeamRow[] | null>(null);
  const [tErr, setTErr] = useState('');
  const load = useCallback(async () => {
    const [p, t] = await Promise.all([sb.rpc('pv_projects'), sb.rpc('pv_teams_overview')]);
    if (p.error) setErr(errText(p.error)); else { setErr(''); setList(p.data as Project[]); }
    if (t.error) setTErr(errText(t.error)); else { setTErr(''); setTeams(t.data as TeamRow[]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const company = teams?.find((t) => t.company);
  return (
    <div>
      <PageHead title={`${TEAM_APP_NAME} — فريق العمل`} sub="تطبيق الموظفين الموحّد: فريق برايم فيو نفسه، ومتابعة فرق كل المشاريع." />
      <AppCard />
      <Seg<Tab> label="القسم" value={tab} onChange={setTab} options={[['mine', 'فريق برايم فيو'], ['all', 'كل الفرق'], ['linked', 'المشاريع المربوطة']]} />
      <div className="team-tab">
        {tab === 'mine' && (company ? <CompanyTeam cafe={company.id} /> : tErr ? <p className="banner is-warn">{tErr}</p> : <Spinner />)}
        {tab === 'all' && <AllTeams list={teams} err={tErr} />}
        {tab === 'linked' && <>
          {err && <p className="banner is-warn">{err}</p>}
          {!list ? !err && <Spinner /> : !list.length ? <p className="empty">لا توجد مشاريع خاصة مربوطة بعد.</p> : (
            <div className="card-grid">
              {list.map((p) => (
                <article key={p.cafe_id} className="card proj-card">
                  <header><span className="proj-dot" style={{ background: p.brand_color }} aria-hidden /><b>{p.name}</b><code dir="ltr">{p.project}</code></header>
                  <p className="muted small"><Users size={14} aria-hidden /> {p.staff} في الفريق · المالك: {p.owners.length ? p.owners.join('، ') : 'لم ينضم بعد'}</p>
                  <p className="muted small" dir="ltr">{p.app_url}</p>
                </article>
              ))}
            </div>
          )}
          <section className="card proj-how">
            <h3><BellRing size={18} aria-hidden /> كيف يعمل الربط</h3>
            <ol>
              <li>كل مشروع جديد فيه موظفون تبنيه برايم فيو يُربط بهذا التطبيق برمجياً عند بنائه.</li>
              <li>مدير المشروع يضغط «فريق العمل» داخل نظامه، فيدخل التطبيق مالكاً لفريقه مباشرة.</li>
              <li>يدعو موظفيه ويحدد أدوارهم ودوامهم وأدواتهم، وتصلهم الإشعارات فوراً.</li>
            </ol>
          </section>
        </>}
      </div>
    </div>
  );
}
