// =========================================================
// خدمة العملاء: كل محادثات Claude مع عملاء برايم كاش، بملخص كل محادثة ونصها الكامل.
// عند انتهاء أي محادثة يصل إشعار فوري بملخصها (pv_0076). «تمت المتابعة» لما يحتاج ردّك.
// =========================================================
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, CircleCheck, Headset, MessageSquareText, RefreshCw, Undo2, User } from 'lucide-react';
import { errText, sb } from '../lib/supabase';
import { fmtDateTime } from '../lib/format';
import { PageHead, Seg } from '../ui/kit';
import { Spinner } from '../ui/states';
import { useToast } from '../ui/toast';

interface Msg { r: 'u' | 'a'; t: string; at: string }
interface Chat {
  id: string; business: string; slug: string; user: string | null; email: string | null;
  started_at: string; last_at: string; ended_at: string | null; turns: number;
  summary: string | null; topic: string | null; needs_reply: boolean; handled_at: string | null; messages: Msg[];
}
type Range = 'today' | 'week' | 'month';
type Filter = 'all' | 'reply' | 'open';
const TZ = 'Asia/Damascus';
const day = (offset: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() - offset * 864e5));
const FROM: Record<Range, number> = { today: 0, week: 6, month: 29 };

export default function Support() {
  const toast = useToast();
  const [range, setRange] = useState<Range>('week');
  const [filter, setFilter] = useState<Filter>('all');
  const [list, setList] = useState<Chat[] | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr('');
    const { data, error } = await sb.rpc('pv_support_list', { p_from: day(FROM[range]), p_to: day(0) });
    if (error) { setErr(errText(error)); setList([]); return; }
    setList(data as Chat[]);
  }, [range]);
  useEffect(() => { setList(null); load(); }, [load]);

  const shown = useMemo(() => (list || []).filter((c) => filter === 'all' || (filter === 'reply' ? c.needs_reply && !c.handled_at : !c.ended_at)), [list, filter]);
  const n = (f: Filter) => (list || []).filter((c) => f === 'all' || (f === 'reply' ? c.needs_reply && !c.handled_at : !c.ended_at)).length;

  async function handled(c: Chat, on: boolean) {
    const { error } = await sb.rpc('pv_support_handled', { p_chat: c.id, p_on: on });
    if (error) { toast(errText(error), true); return; }
    setList((l) => (l || []).map((x) => (x.id === c.id ? { ...x, handled_at: on ? new Date().toISOString() : null } : x)));
  }

  return (
    <div>
      <PageHead title="خدمة العملاء" sub="محادثات Claude مع عملاء برايم كاش. يصلك إشعار بملخص كل محادثة فور انتهائها.">
        <button className="btn btn-sm" type="button" onClick={load}><RefreshCw size={15} /> تحديث</button>
      </PageHead>
      <div className="filters">
        <Seg label="الفترة" value={range} onChange={setRange} options={[['today', 'اليوم'], ['week', 'آخر 7 أيام'], ['month', 'آخر 30 يوماً']]} />
        <Seg label="التصفية" value={filter} onChange={setFilter} options={[['all', `الكل (${n('all')})`], ['reply', `يحتاج ردّك (${n('reply')})`], ['open', `جارية (${n('open')})`]]} />
      </div>
      {err && <p className="form-error" role="alert">{err}</p>}
      {!list ? <Spinner /> : !shown.length
        ? <div className="state"><span className="state-ico"><Headset size={26} /></span><h3>لا توجد محادثات هنا</h3><p>غيّر الفترة أو التصفية. تظهر هنا كل محادثة يبدؤها عميل من «خدمة العملاء» داخل برايم كاش.</p></div>
        : <div className="cards">{shown.map((c) => (
          <article key={c.id} className={`card rec${c.needs_reply && !c.handled_at ? ' is-new' : ''}`}>
            <div className="rec-head">
              <b>{c.business}</b>
              {c.topic && <span className="badge">{c.topic}</span>}
              <span className="spacer" />
              {!c.ended_at ? <span className="badge is-warn">جارية</span>
                : c.needs_reply ? <span className={`badge ${c.handled_at ? 'is-ok' : 'is-bad'}`}>{c.handled_at ? 'تمت المتابعة' : 'يحتاج ردّك'}</span>
                : <span className="badge is-ok">انتهت</span>}
            </div>
            <p className="rec-meta muted">{c.user && <span>{c.user}</span>}{c.email && <span dir="ltr" className="ellip">{c.email}</span>}<span>{fmtDateTime(c.started_at)}</span><span>{c.turns} {c.turns === 1 ? 'رسالة' : c.turns === 2 ? 'رسالتان' : c.turns <= 10 ? 'رسائل' : 'رسالة'}</span></p>
            <p className="rec-note">{c.summary || (c.ended_at ? 'لا يوجد ملخص.' : 'المحادثة جارية، ويصلك ملخصها عند انتهائها.')}</p>
            <div className="row row-start">
              <button className="btn btn-sm" type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}><MessageSquareText size={15} /> {open === c.id ? 'إخفاء المحادثة' : 'عرض المحادثة'}</button>
              {c.needs_reply && (c.handled_at
                ? <button className="btn btn-sm btn-ghost" type="button" onClick={() => handled(c, false)}><Undo2 size={15} /> إلغاء «تمت المتابعة»</button>
                : <button className="btn btn-primary btn-sm" type="button" onClick={() => handled(c, true)}><CircleCheck size={15} /> تمت المتابعة</button>)}
            </div>
            {open === c.id && (
              <ol className="sup-thread">{c.messages.map((m, i) => (
                <li key={i} className={`sup-msg is-${m.r}`}>
                  <span className="sup-who">{m.r === 'u' ? <><User size={13} /> {c.user || 'العميل'}</> : <><Bot size={13} /> Claude</>}<small className="muted"> · {fmtDateTime(m.at)}</small></span>
                  <p>{m.t}</p>
                </li>
              ))}</ol>
            )}
          </article>
        ))}</div>}
    </div>
  );
}
