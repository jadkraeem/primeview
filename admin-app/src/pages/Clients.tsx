// =========================================================
// عملاء برايم كاش: حالة الاشتراك، التجديد، نوع النشاط، والأدوات المفتوحة. الفروع تظهر تحت نشاطها الرئيسي.
// كل تغيير يُحفظ فوراً ويصل إلى العميل مباشرة.
// =========================================================
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CalendarPlus, CirclePause, CirclePlay, Palette, Type, RefreshCw, Search, SlidersHorizontal, Store } from 'lucide-react';
import { errText, sb } from '../lib/supabase';
import { daysLeft, digits, fmtDay } from '../lib/format';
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
          : <div className="cards">{list.map((c) => <ClientCard key={c.id} c={c} parent={clients.find((x) => x.id === c.parent_id)} onMods={() => setMods(c)} />)}</div>}
      </>}
      {mods && <ModulesModal c={mods} onClose={() => setMods(null)} />}
    </div>
  );
}

function ClientCard({ c, parent, onMods }: { c: Client; parent?: Client; onMods: () => void }) {
  const { patchClient, reload } = useBusinessData();
  const { modules } = useContent();
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [label, tone] = STATE[c.state] || STATE.none, left = daysLeft(c.ends_at);
  const nameOf = (id: string) => modules.find((m) => m.id === id)?.name || id;

  async function renew(months: number) {
    if (!await dialogs.confirm(`تجديد «${c.name}» ${months === 12 ? 'سنة' : 'شهراً واحداً'}؟ تأكد من استلام الدفع. تُضاف المدة إلى تاريخ الانتهاء، أو من اليوم إذا كان منتهياً.`, { ok: 'تجديد', danger: false })) return;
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
        {c.state !== 'suspended' && <button className="btn btn-sm" type="button" disabled={busy} onClick={() => renew(1)}><CalendarPlus size={15} /> شهر</button>}
        {c.state !== 'suspended' && <button className="btn btn-sm" type="button" disabled={busy} onClick={() => renew(12)}><CalendarPlus size={15} /> سنة</button>}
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
