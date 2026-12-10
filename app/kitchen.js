// =========================================================
// تطبيق PrimeView — شاشة «المطبخ» بتصميم ديلي دوز
// تلات أعمدة: جديد ← عم يتحضّر ← جاهز، مع مؤقت لكل طلب وصوت تنبيه.
// =========================================================
import { sb, $, toast, errText, fmtNum, registerSW } from './core.js';
import { bootTool, withBusy } from './kit/kit.js';
import { fmtTime, elapsed, minutesSince, LATE_MIN, orderPlace, linesHTML, soundButton, beep, startOrdersFeed, setStatus } from './kit/orders-kit.js';
import { esc } from './core.js';
import { printKitchen, autoPrintOn, autoPrintButton, startPrintLog } from './kit/print-kit.js';

let cafe = null, root = null, orders = [];
const fresh = new Set();
const COLS = [
  { key: 'new', title: 'جديد', action: { to: 'preparing', label: 'بدء التحضير', cls: 'btn-gold' } },
  { key: 'preparing', title: 'قيد التحضير', action: { to: 'ready', label: 'جاهز ✓', cls: 'btn-ok' } },
  { key: 'ready', title: 'جاهز للتسليم', action: null },
];

async function start() {
  const r = await bootTool({ sb, active: 'kitchen', title: '👨‍🍳 المطبخ', module: 'kitchen', label: 'شاشة المطبخ' });
  if (!r) return;
  ({ cafe, root } = r);
  root.classList.add('k-page');
  $('#top-actions').innerHTML = `<span class="conn" id="conn" title="الاتصال اللحظي بالطلبات"></span>
    <button class="btn btn-sm" id="auto-btn" type="button"></button>
    <button class="btn btn-sm" id="sound-btn" type="button"></button>`;
  soundButton($('#sound-btn'));
  autoPrintButton($('#auto-btn'));
  startPrintLog();
  root.innerHTML = '<div class="k-board" id="board"><div class="state" style="grid-column:1/-1"><div class="spinner"></div>جارٍ تحميل الطلبات…</div></div>';
  startOrdersFeed({
    cafeId: cafe.id,
    onData: (data, newIds) => {
      orders = data.orders;
      if (newIds.length) {
        newIds.forEach((id) => fresh.add(id));
        beep(3);
        toast(newIds.length > 1 ? `${fmtNum(newIds.length)} طلبات جديدة` : `طلب جديد · ${orderPlace(orders.find((o) => o.id === newIds[0]))}`);
        setTimeout(() => newIds.forEach((id) => fresh.delete(id)), 6000);
        // طباعة تلقائية لورقة المطبخ (للطلبات اللي ما انطبعتلها ورقة)
        if (autoPrintOn()) {
          newIds.map((id) => orders.find((o) => o.id === id)).filter((o) => o && !o.ticket_at)
            .forEach((o) => { printKitchen(cafe.id, o); o.ticket_at = new Date().toISOString(); });
        }
      }
      render();
    },
    onConn: (s) => { const c = $('#conn'); if (c) c.className = `conn ${s}`; },
    onError: (e) => toast(errText(e), true),
  });
  setInterval(tick, 1000);
}

function card(o, col) {
  const done = o.status === 'ready', mins = minutesSince(o.created_at);
  const cls = done ? '' : mins >= LATE_MIN ? 'late' : mins >= LATE_MIN * 0.7 ? 'warn' : '';
  return `<article class="order ${cls}${fresh.has(o.id) ? ' is-new' : ''}" data-id="${o.id}">
    <div class="order-head">
      <b>${esc(orderPlace(o))}</b>
      <span class="muted num" style="font-size:13px">#${fmtNum(o.no)} · ${esc(fmtTime(o.created_at))}</span>
      <span class="timer num" ${done ? '' : `data-since="${esc(o.created_at)}"`}>${done ? '✓' : elapsed(o.created_at)}</span>
    </div>
    <div class="order-body">${linesHTML(o)}${o.note ? `<div class="order-line"><span class="note">📝 ${esc(o.note)}</span></div>` : ''}</div>
    <div class="order-foot">${col.action ? `<button class="btn ${col.action.cls}" data-to="${col.action.to}" type="button">${col.action.label}</button>` : ''}
      <button class="btn btn-sm btn-ghost k-print" data-ticket type="button" aria-label="اطبع ورقة المطبخ" title="${o.ticket_at ? 'طُبعت ورقته · اطبع نسخة' : 'اطبع ورقة المطبخ'}">🖨️${o.ticket_at ? ' ✓' : ''}</button></div>
  </article>`;
}

function render() {
  $('#board').innerHTML = COLS.map((c) => {
    // الجاهز بينشال من شاشة المطبخ بعد ٢٠ دقيقة (التسليم عند الكاشير)
    const list = orders.filter((o) => o.status === c.key && (c.key !== 'ready' || minutesSince(o.ready_at || o.created_at) < 20));
    return `<section class="k-col" data-col="${c.key}">
      <div class="k-col-head"><h2>${c.title}</h2><span class="badge num">${fmtNum(list.length)}</span></div>
      <div class="k-col-body">${list.length ? list.map((o) => card(o, c)).join('') : '<div class="state">لا توجد طلبات</div>'}</div>
    </section>`;
  }).join('');
}

function tick() {
  document.querySelectorAll('.order [data-since]').forEach((el) => {
    el.textContent = elapsed(el.dataset.since);
    const m = minutesSince(el.dataset.since), c = el.closest('.order');
    c.classList.toggle('late', m >= LATE_MIN);
    c.classList.toggle('warn', m < LATE_MIN && m >= LATE_MIN * 0.7);
  });
}

document.addEventListener('click', async (e) => {
  const pb = e.target.closest('[data-ticket]');
  if (pb && root?.contains(pb) && !pb.disabled) {
    const o = orders.find((x) => x.id === Number(pb.closest('[data-id]').dataset.id));
    if (!o) return;
    withBusy(pb, true);
    const d = await printKitchen(cafe.id, o);
    withBusy(pb, false);
    if (d) { orders[orders.indexOf(o)] = d; render(); }
    return;
  }
  const btn = e.target.closest('[data-to]');
  if (!btn || !root?.contains(btn) || btn.disabled) return;
  const id = Number(btn.closest('[data-id]').dataset.id);
  withBusy(btn, true);
  try {
    const o = await setStatus(cafe.id, id, btn.dataset.to);
    const i = orders.findIndex((x) => x.id === id);
    if (i >= 0) orders[i] = o;
    fresh.delete(id);
    render();
    if (o.status === 'ready') toast(`الطلب #${o.no} جاهز ✓`);
  } catch (err) { toast(errText(err), true); withBusy(btn, false); }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
