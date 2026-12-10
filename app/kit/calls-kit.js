// =========================================================
// نداءات الطاولات (الكرسون، الفحم، الحساب): مشترك بين شاشة الطلبات وشاشة الصالة.
// الزبون يرسل النداء من منيو طاولته، ويظهر هنا لحظياً مع صوت، ويُغلق بزر «تم».
// =========================================================
import { sb, esc, fmtNum } from '../core.js';
import { elapsed, minutesSince, beep } from './orders-kit.js';

export const CALL = {
  waiter: { icon: '✋', label: 'نداء الكرسون', short: 'كرسون' },
  charcoal: { icon: '🔥', label: 'تغيير الفحم', short: 'فحم' },
  bill: { icon: '🧾', label: 'طلب الحساب', short: 'الحساب' },
};
export const CALL_LATE = 3;   // النداء يصير أحمر بعد ٣ دقائق دون استجابة

/** تحميل النداءات وتنبيه بالصوت عند وصول نداء جديد. reload() يُستدعى عند كل بثّ «call» */
export function callsFeed(cafeId, onData, onError) {
  let known = null, busy = false, again = false;
  async function load() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      const { data, error } = await sb.rpc('calls_list', { p_cafe: cafeId });
      if (error) throw error;
      const open = data.calls.filter((c) => !c.done_at);
      const fresh = known ? open.filter((c) => !known.has(c.id)).map((c) => c.id) : [];
      known = new Set(open.map((c) => c.id));
      if (fresh.length) beep(2);
      onData(data, fresh);
    } catch (e) { onError?.(e); }
    busy = false;
    if (again) { again = false; load(); }
  }
  const poll = setInterval(load, 30000);
  load();
  return { reload: load, stop: () => clearInterval(poll) };
}

/** بطاقة نداء: big = شاشة الصالة (أزرار كبيرة)، وإلا شريحة في شريط الطلبات */
export function callHTML(c, { big = false, fresh = false } = {}) {
  const k = CALL[c.kind] || CALL.waiter, done = !!c.done_at;
  const late = !done && minutesSince(c.at) >= CALL_LATE;
  return `<article class="call-card${big ? ' big' : ''}${done ? ' done' : ''}${late ? ' late' : ''}${fresh ? ' is-new' : ''} k-${esc(c.kind)}" data-call="${c.id}">
    <span class="call-ico" aria-hidden="true">${k.icon}</span>
    <div class="call-main"><b>طاولة <span class="num">${fmtNum(c.table)}</span>${c.table_label ? `<span class="call-tname"> — ${esc(c.table_label)}</span>` : ''}</b><small>${esc(k.label)}</small></div>
    ${done ? `<span class="call-by">✓ ${esc(c.by || 'تم')}</span>`
      : `<span class="timer num" data-since="${esc(c.at)}">${elapsed(c.at)}</span>
         <button class="btn ${big ? '' : 'btn-sm '}btn-ok" type="button" data-call-done>تم ✓</button>`}
  </article>`;
}

/** تحديث المؤقتات ولون التأخير كل ثانية */
export function tickCalls(root) {
  root.querySelectorAll('.call-card [data-since]').forEach((el) => {
    el.textContent = elapsed(el.dataset.since);
    el.closest('.call-card').classList.toggle('late', minutesSince(el.dataset.since) >= CALL_LATE);
  });
}

export async function callDone(cafeId, id) {
  const { error } = await sb.rpc('call_done', { p_cafe: cafeId, p_id: id });
  if (error) throw error;
}
