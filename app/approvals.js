// =========================================================
// تطبيق PrimeView — أداة «الموافقات» بتصميم ديلي دوز
// المالك والمدير: طلبات الكاشير (إلغاء/تعديل طلب، تعديل/حذف مصروف) بموافقة أو رفض. الموافقة بتطبّق التغيير فوراً.
// الكاشير: طلباته وشو صار فيها، ويقدر يسحب طلبه قبل القرار.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, registerSW } from './core.js';
import { bootTool, withBusy } from './kit/kit.js';
import { onCafeChanges } from './kit/pay-kit.js';
import { beep, orderPlace, linesHTML } from './kit/orders-kit.js';
import { KIND_LABEL, askReason } from './kit/approvals-kit.js';

let cafe = null, root = null, rows = [], lastPending = null;
const boss = () => ['owner', 'manager'].includes(cafe.role);
const fmtWhen = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const STATUS = { pending: ['⏳ بالانتظار', 'badge-warn'], approved: ['✓ تمت الموافقة', 'badge-ok'], rejected: ['✕ مرفوض', 'badge-danger'], withdrawn: ['مسحوب', ''] };

async function start() {
  const r = await bootTool({ sb, active: 'approvals', title: '🔔 الموافقات', module: null, label: 'الموافقات' });
  if (!r) return;
  ({ cafe, root } = r);
  $('#top-actions').innerHTML = '<span class="conn" id="conn" title="التحديث اللحظي"></span>';
  root.innerHTML = `<div class="page-head"><h2>الموافقات</h2></div>
    <p class="muted" style="margin-bottom:14px">${boss()
    ? 'طلبات الكاشير التي تحتاج إلى موافقتك: إلغاء طلب أو تعديله بعد ربع ساعة (أو بعد الفاتورة)، وتعديل مصروف أو حذفه. تطبّق الموافقة التغيير فوراً وتُسجَّل في سجل التتبع.'
    : 'طلباتك إلى المالك والمدير وما آلت إليه (آخر ٧ أيام).'}</p>
    <div data-body><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>`;
  await load();
  onCafeChanges(cafe.id, load, { onConn: (s) => { const c = $('#conn'); if (c) c.className = `conn ${s}`; } });
}

let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  const { data, error } = await sb.rpc('requests_list', { p_cafe: cafe.id, p_pending_only: false });
  loading = false;
  if (error) { $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p></div>`; return; }
  rows = data.rows;
  if (boss() && lastPending !== null && data.pending > lastPending) beep(2);
  lastPending = data.pending;
  render();
}

function target(r) {
  if (r.order) {
    const o = r.order;
    return `<div class="req-target"><b>${esc(orderPlace(o))}</b> <span class="muted num">#${fmtNum(o.no)} · ${esc(fmtPrice(o.total))}${o.paid ? ' · مدفوع' : ''}${o.status === 'cancelled' ? ' · ملغى' : ''}</span>
      <div class="order-body" style="padding:6px 0 0">${linesHTML(o)}</div></div>`;
  }
  if (r.expense) {
    const e = r.expense;
    return `<div class="req-target"><b>${esc(e.category)}</b> <span class="muted num">${esc(fmtPrice(e.amount))}${e.from_drawer ? ' · من الدرج' : ''} · ${esc(e.by)}</span>${e.note ? `<br><small class="muted">${esc(e.note)}</small>` : ''}</div>`;
  }
  return '<p class="muted">لم يعد موجوداً.</p>';
}

function card(r) {
  const [label, cls] = STATUS[r.status];
  return `<article class="card req-card${r.status === 'pending' ? ' is-pending' : ''}" data-id="${r.id}">
    <div class="req-head"><span class="badge ${r.kind.startsWith('order') ? 'badge-gold' : ''}">${KIND_LABEL[r.kind]}</span>
      <b>${esc(r.subject)}</b><span class="badge ${cls}" style="margin-inline-start:auto">${label}</span></div>
    <p class="req-summary">${esc(r.summary)}</p>
    <p class="muted req-meta">السبب: <b>${esc(r.reason)}</b> · ${esc(r.by)} · ${esc(fmtWhen(r.at))}</p>
    ${target(r)}
    ${r.status !== 'pending' && r.decided_by ? `<p class="muted req-meta">${r.status === 'approved' ? 'وافق' : 'رفض'}: ${esc(r.decided_by)} · ${esc(fmtWhen(r.decided_at))}${r.decide_note ? ` · «${esc(r.decide_note)}»` : ''}</p>` : ''}
    ${r.status === 'pending' ? `<div class="row req-acts">${boss()
    ? '<button class="btn btn-add" type="button" data-yes>✓ موافقة</button><button class="btn btn-red" type="button" data-no>✕ رفض</button>'
    : r.mine ? '<button class="btn btn-sm btn-ghost" type="button" data-withdraw>سحب الطلب</button>' : ''}</div>` : ''}
  </article>`;
}

function render() {
  const pend = rows.filter((r) => r.status === 'pending'), done = rows.filter((r) => r.status !== 'pending');
  $('[data-body]').innerHTML = `
    <section class="section"><h3>بالانتظار ${pend.length ? `<span class="badge badge-warn num">${fmtNum(pend.length)}</span>` : ''}</h3>
      ${pend.length ? `<div class="req-grid">${pend.map(card).join('')}</div>` : '<div class="state"><div style="font-size:40px">✅</div><h3>لا توجد طلبات بالانتظار</h3></div>'}</section>
    ${done.length ? `<section class="section"><h3>آخر ٧ أيام</h3><div class="req-grid">${done.map(card).join('')}</div></section>` : ''}`;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !root?.contains(b) || b.disabled) return;
  const r = rows.find((x) => String(x.id) === b.closest('[data-id]')?.dataset.id);
  if (!r) return;
  if (b.dataset.yes !== undefined || b.dataset.no !== undefined) {
    const yes = b.dataset.yes !== undefined;
    let note = '';
    if (!yes) {
      note = await askReason(`رفض: ${KIND_LABEL[r.kind]} ${r.subject}`, { label: 'ملاحظة للكاشير', ok: 'رفض', danger: true, optional: true });
      if (note === null) return;
    }
    withBusy(b, true);
    const { error } = await sb.rpc('request_decide', { p_cafe: cafe.id, p_id: r.id, p_approve: yes, p_note: note });
    withBusy(b, false);
    if (error) { toast(`${yes ? 'لم يُطبَّق' : 'لم يُرفض'}: ${errText(error)}`, true); return; }
    toast(yes ? 'تمت الموافقة وطُبّق التغيير ✓' : 'رُفض الطلب');
    load();
  } else if (b.dataset.withdraw !== undefined) {
    withBusy(b, true);
    const { error } = await sb.rpc('request_withdraw', { p_cafe: cafe.id, p_id: r.id });
    withBusy(b, false);
    if (error) { toast(errText(error), true); return; }
    toast('سُحب الطلب'); load();
  }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
