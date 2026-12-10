// =========================================================
// تطبيق PrimeView — أداة «الطلبات» (الكاشير) بتصميم ديلي دوز
// الطلبات اللحظية من منيو الطاولات والسفري، طلب من الكاونتر، إعدادات الطاولات وأكواد QR.
// الصلاحيات والأسعار بالقاعدة (pv_0006)؛ هون الواجهة بس.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber, registerSW } from './core.js';
import { bootTool, openModal, withBusy, confirmDialog } from './kit/kit.js';
import { fmtTime, elapsed, minutesSince, LATE_MIN, STATUS, orderPlace, linesHTML, soundButton, beep, startOrdersFeed, setStatus } from './kit/orders-kit.js';
import { qrCard, printCards } from './kit/qr.js';
import { payDialog, METHODS } from './kit/pay-kit.js';
import { printKitchen, printInvoice, autoPrintOn, autoPrintButton, startPrintLog, printThermal, kitchenTpl } from './kit/print-kit.js';
import { outbox, onOutbox, startOutbox, dropFromOutbox, retryItem, markPrinted } from './kit/offline-kit.js';
import { orderDirect, askReason, requestApproval, editOrderDialog, pendingRequests, approvalsBadge } from './kit/approvals-kit.js';
import { mountPOS } from './kit/pos-kit.js';
import { setTables, tableText, tableLabel, tableOff } from './kit/tables-kit.js';
import { callsFeed, callHTML, tickCalls, callDone, CALL } from './kit/calls-kit.js';

let cafe = null, root = null, feed = null, calls = null;
let callsData = { settings: { waiter: true, charcoal: false, bill: true }, calls: [] };
let board = { role: 'owner', settings: { tables: 10, accepting: true, takeaway: true }, orders: [] };
// يكتمل عند وصول أول لوحة (فيها عدد الطاولات وصلاحية السعر الخاص)
let boardLoaded; const boardReady = new Promise((r) => { boardLoaded = r; });
let view = 'active';          // active | new | preparing | ready | unpaid | today
const fresh = new Set();
let pending = new Map();      // رقم الطلب ← طلب موافقة بالانتظار
let badge = null;
const canManage = () => ['owner', 'manager'].includes(board.role);
const canPay = () => !!cafe?.modules?.accounting && board.role !== 'kitchen';   // المحاسبة مفعّلة: الدفع على كل طلب
const isUnpaid = (o) => !o.paid && o.status !== 'cancelled';
const allDay = () => view === 'today' || view === 'unpaid';
const tableUrl = (n) => new URL(`../m/?c=${encodeURIComponent(cafe.slug)}${n ? `&t=${n}` : ''}`, location.href).href;

async function start() {
  const r = await bootTool({ sb, active: 'orders', title: '🧾 الطلبات', module: 'orders', label: 'أداة الطلبات' });
  if (!r) return;
  ({ cafe, root } = r);
  const want = new URLSearchParams(location.search).get('view');
  if (want === 'unpaid' && cafe.modules.accounting) view = 'unpaid';
  $('#top-actions').innerHTML = `<span class="conn" id="conn" title="الاتصال اللحظي بالطلبات"></span>
    <button class="btn btn-sm" id="auto-btn" type="button"></button>
    <button class="btn btn-sm" id="sound-btn" type="button"></button>`;
  soundButton($('#sound-btn'));
  autoPrintButton($('#auto-btn'));
  startPrintLog();
  badge = approvalsBadge(cafe, $('#top-actions'));
  root.innerHTML = `<div class="net-bar hidden" data-netbar role="status"></div>
    <div data-orders-view>
    <div class="page-head"><h2>الطلبات</h2>
      <div class="row">
        <button class="btn btn-add" type="button" data-new-order>+ طلب جديد</button>
        <button class="btn hidden" type="button" data-settings>⚙️ الطاولات والإعدادات</button>
      </div></div>
    <section class="calls-bar hidden" data-calls aria-live="polite"></section>
    <p class="note hidden" data-paused>⏸️ استقبال الطلبات من المنيو متوقف حالياً، والزبون يرى المنيو فقط. فعّله من «الإعدادات».</p>
    <div class="filters" data-filters role="tablist" aria-label="تصفية الطلبات"></div>
    <section data-outbox class="hidden"></section>
    <div data-list><div class="state"><div class="spinner"></div>جارٍ تحميل الطلبات…</div></div></div>
    <div data-pos-view class="hidden"></div>`;
  if (new URLSearchParams(location.search).get('new') === '1') newOrder();
  feed = startOrdersFeed({
    cafeId: cafe.id,
    scope: () => (allDay() ? 'today' : 'active'),
    onData: (data, newIds) => {
      board = data;
      setTables(data.settings?.table_list);
      boardLoaded();
      if (newIds.length) {
        newIds.forEach((id) => fresh.add(id));
        beep(3);
        const o = data.orders.find((x) => x.id === newIds[0]);
        toast(newIds.length > 1 ? `${fmtNum(newIds.length)} طلبات جديدة` : `طلب جديد #${o.no} · ${orderPlace(o)}`);
        setTimeout(() => { newIds.forEach((id) => fresh.delete(id)); }, 6000);
        if (autoPrintOn()) autoTickets(newIds);
      }
      render();
      loadPending();
    },
    onConn: (s) => { const c = $('#conn'); if (c) c.className = `conn ${s}`; },
    onError: (e) => toast(errText(e), true),
    onCall: () => calls?.reload(),
  });
  // نداءات الطاولات: شريط فوق الطلبات
  calls = callsFeed(cafe.id, (data, freshIds) => {
    callsData = data;
    paintCalls(freshIds);
    if (freshIds.length) {
      const c = data.calls.find((x) => x.id === freshIds[0]);
      toast(freshIds.length > 1 ? `${fmtNum(freshIds.length)} نداءات جديدة من الطاولات` : `${CALL[c.kind].icon} ${tableText(fmtNum(c.table), c.table_label)}: ${CALL[c.kind].label}`);
    }
  }, () => { /* النداءات اختيارية: لا نزعج الكاشير بخطئها */ });
  setInterval(tick, 1000);
  // الطلبات المحفوظة على الجهاز دون اتصال: تُرسل تلقائياً عند عودته
  onOutbox(paintOutbox);
  outboxCtl = startOutbox(cafe.id, {
    onSent: (o) => {
      toast(`وصل الطلب المحفوظ إلى المطبخ: #${o.no} ✓`);
      if (!board.orders.some((x) => x.id === o.id)) board.orders.push(o);
      render(); feed.reload();
    },
    onFailed: (_it, msg) => { beep(1); toast(`لم يُقبل طلب محفوظ: ${msg}`, true); },
  });
  paintOutbox();
}

// ---------- دون اتصال: شريط الحالة والطلبات المحفوظة على الجهاز ----------
let outboxCtl = null;
const viewOf = (it) => ({ ...it.view, no: 'مؤقت', created_at: new Date(it.at).toISOString() });
function printQueued(it) {
  printThermal(kitchenTpl(viewOf(it)));
  markPrinted(cafe.id, it.ref);
}
function paintOutbox() {
  const list = outbox(cafe.id), off = !navigator.onLine;
  const waiting = list.filter((x) => !x.error).length, failed = list.length - waiting;
  const bar = $('[data-netbar]');
  bar.classList.toggle('hidden', !off && !list.length);
  bar.classList.toggle('off', off);
  bar.innerHTML = off
    ? `<span>⚠️ لا يوجد اتصال بالإنترنت. الطلبات الجديدة تُحفظ على هذا الجهاز وتُرسل تلقائياً عند عودته.</span>${list.length ? `<span class="badge num">${fmtNum(list.length)} محفوظ</span>` : ''}`
    : waiting ? `<span>⏳ جارٍ إرسال ${fmtNum(waiting)} طلب محفوظ…</span><button class="btn btn-sm" type="button" data-ob-flush>إرسال الآن</button>`
      : failed ? `<span>⛔ ${fmtNum(failed)} طلب محفوظ لم يُقبل. راجعه في الأسفل.</span>` : '';
  const box = $('[data-outbox]');
  box.classList.toggle('hidden', !list.length);
  box.innerHTML = list.length ? `<h3 class="list-title">محفوظة على هذا الجهاز (لم تصل إلى المطبخ بعد)</h3>
    <div class="orders-grid">${list.map((it) => {
      const v = viewOf(it);
      return `<article class="order pending-sync${it.error ? ' failed' : ''}" data-ref="${esc(it.ref)}">
        <div class="order-head"><b>${esc(orderPlace(v))}</b>
          <span class="muted num" style="font-size:13px">${esc(fmtTime(v.created_at))}</span>
          <span class="badge ${it.error ? 'badge-danger' : 'badge-warn'}">${it.error ? '⛔ لم يُقبل' : '⏳ بانتظار الاتصال'}</span></div>
        <div class="order-body">
          ${v.lines.map((l) => `<div class="order-line"><span class="q num">${fmtNum(l.qty)}×</span>${esc(l.name)}${l.note ? ` <span class="note">(${esc(l.note)})</span>` : ''}</div>`).join('')}
          ${v.note ? `<div class="order-line"><span class="note">📝 ${esc(v.note)}</span></div>` : ''}
          ${it.error ? `<div class="order-line pending-req">السبب: ${esc(it.error)}</div>` : ''}
        </div>
        <div class="order-foot"><span class="num">${esc(fmtPrice(v.total))}</span>
          <div class="row" style="gap:6px">
            <button class="btn btn-sm btn-ghost" type="button" data-ob-print>🎫 ${it.printed ? 'نسخة ورقة المطبخ' : 'ورقة المطبخ'}</button>
            ${it.error ? '<button class="btn btn-sm" type="button" data-ob-retry>إعادة المحاولة</button><button class="btn btn-sm btn-ghost" type="button" data-ob-drop>حذف من الجهاز</button>' : ''}
          </div></div>
      </article>`;
    }).join('')}</div>` : '';
}
async function outboxClick(e) {
  if (e.target.closest('[data-ob-flush]')) { outboxCtl?.flush(); return true; }
  const art = e.target.closest('[data-ref]');
  if (!art) return false;
  const it = outbox(cafe.id).find((x) => x.ref === art.dataset.ref);
  if (!it) return true;
  if (e.target.closest('[data-ob-print]')) printQueued(it);
  else if (e.target.closest('[data-ob-retry]')) { retryItem(cafe.id, it.ref); outboxCtl?.flush(); }
  else if (e.target.closest('[data-ob-drop]')) {
    if (await confirmDialog('حذف هذا الطلب من الجهاز؟ لن يصل إلى المطبخ ولن يُسجَّل.', 'حذف')) { dropFromOutbox(cafe.id, it.ref); toast('حُذف الطلب المحفوظ'); }
  }
  return true;
}

// ---------- الطباعة ----------
/** طباعة تلقائية لورقة المطبخ (للطلبات الجديدة اللي ما انطبعتلها ورقة) */
function autoTickets(ids) {
  ids.map((id) => board.orders.find((x) => x.id === id)).filter((o) => o && !o.ticket_at)
    .forEach((o) => { o.ticket_at = new Date().toISOString(); printKitchen(cafe.id, { ...o, ticket_at: null }); });
}
async function ticket(btn, id) {
  const o = board.orders.find((x) => x.id === id);
  if (!o) return;
  withBusy(btn, true);
  const d = await printKitchen(cafe.id, o);
  withBusy(btn, false);
  if (d) replace(d);
}
async function invoice(btn, id, extra = {}) {
  const o = board.orders.find((x) => x.id === id) || extra;
  if (!o?.id) return;
  if (btn) withBusy(btn, true);
  const d = await printInvoice(cafe.id, { ...o, ...extra });
  if (btn) withBusy(btn, false);
  if (d) replace(d);
}
function replace(d) {
  const i = board.orders.findIndex((x) => x.id === d.id);
  if (i >= 0) { board.orders[i] = d; render(); }
}

// ---------- الموافقات ----------
let pendingBusy = false;
async function loadPending() {
  if (pendingBusy || board.role === 'kitchen') return;
  pendingBusy = true;
  const rows = await pendingRequests(cafe.id);
  pendingBusy = false;
  const next = new Map(rows.filter((r) => r.order_id).map((r) => [r.order_id, r]));
  const changed = next.size !== pending.size || [...next.keys()].some((k) => !pending.has(k));
  pending = next;
  if (changed) render();
  badge?.refresh();
}
async function editOrder(id) {
  const o = board.orders.find((x) => x.id === id);
  if (!o) return;
  const d = await editOrderDialog(cafe, o);
  if (d && typeof d === 'object') replace(d);
  if (d) { feed.reload(); loadPending(); }
}

// ---------- نقل ودمج ----------
async function moveOrder(id) {
  const o = board.orders.find((x) => x.id === id);
  if (!o) return;
  const m = openModal(`🔀 ${o.paid ? 'نقل' : 'نقل أو دمج'} الطلب #${o.no}`, '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>');
  const { data, error } = await sb.rpc('orders_board', { p_cafe: cafe.id, p_scope: 'today' });
  if (error) { m.body.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
  const open = data.orders.filter((x) => x.status !== 'cancelled' && x.status !== 'done' || (x.status === 'done' && !x.paid));
  const busy = new Set(open.filter((x) => x.kind === 'table' && x.id !== o.id).map((x) => x.table));
  const others = open.filter((x) => x.id !== o.id && !x.paid && x.status !== 'cancelled');
  let kind = o.kind === 'table' ? 'table' : o.kind;
  m.body.innerHTML = `
    <h4 class="mv-h">نقل إلى مكان آخر <small class="muted">(حالياً: ${esc(orderPlace(o))})</small></h4>
    <div class="row" style="margin-bottom:6px">
      <div class="seg" data-mv-kinds>${[['table', 'طاولة'], ['counter', 'كاونتر'], ['takeaway', 'سفري']].map(([k, l]) => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select class="input${kind === 'table' ? '' : ' hidden'}" data-mv-table style="width:auto;min-width:150px" aria-label="الطاولة الجديدة">
        <option value="">اختر الطاولة</option>
        ${Array.from({ length: Math.max(board.settings.tables, 1) }, (_, i) => i + 1).filter((t) => !(o.kind === 'table' && o.table === t))
          .map((t) => `<option value="${t}">${esc(tableText(t))}${tableOff(t) ? ' (موقوفة)' : ''}${busy.has(t) ? ' (عليها طلب)' : ''}</option>`).join('')}
      </select>
      <button class="btn btn-gold" type="button" data-mv-go>🔀 نقل</button>
    </div>
    ${o.paid ? '' : `<hr class="mv-sep">
    <h4 class="mv-h">دمج مع طلب آخر (فاتورة واحدة)</h4>
    <p class="muted" style="margin-bottom:8px">تُضاف أصناف هذا الطلب إلى الطلب الذي تختاره، ويُغلق هذا الطلب. مفيد عندما تريد طاولتان الدفع معاً.</p>
    ${others.length ? `<div class="mv-list" role="radiogroup" aria-label="الطلب الذي سيُضم إليه">${others.map((x) => `<label class="mv-pick">
        <input type="radio" name="into" value="${x.id}"><span><b>${esc(orderPlace(x))}</b> <span class="muted num">#${fmtNum(x.no)}</span>
        <small class="muted">${esc(x.lines.map((l) => `${l.qty}× ${l.name}`).join('، ').slice(0, 70))}</small></span>
        <b class="num">${esc(fmtPrice(x.total))}</b></label>`).join('')}</div>
      <button class="btn btn-add" type="button" data-mg-go style="width:100%;margin-top:10px" disabled>دمج</button>`
    : '<p class="muted">لا توجد اليوم طلبات أخرى مفتوحة وغير مدفوعة.</p>'}`}
    <p class="form-error" role="alert"></p>`;
  const err = m.body.querySelector('.form-error'), sel = m.body.querySelector('[data-mv-table]');
  m.body.addEventListener('change', (e) => {
    if (e.target.name === 'into') m.body.querySelector('[data-mg-go]').disabled = false;
  });
  m.body.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    err.textContent = '';
    if (b.dataset.k) {
      kind = b.dataset.k;
      m.body.querySelectorAll('[data-k]').forEach((x) => x.classList.toggle('on', x === b));
      sel.classList.toggle('hidden', kind !== 'table');
    } else if (b.dataset.mvGo !== undefined) {
      if (kind === 'table' && !sel.value) { err.textContent = 'اختر الطاولة الجديدة.'; sel.focus(); return; }
      withBusy(b, true);
      const { data: d, error: er } = await sb.rpc('order_move', { p_cafe: cafe.id, p_id: o.id, p_kind: kind, p_table: kind === 'table' ? Number(sel.value) : null });
      withBusy(b, false);
      if (er) { err.textContent = errText(er); return; }
      m.close(); replace(d); feed.reload();
      toast(`نُقل الطلب #${o.no} إلى ${orderPlace(d)} ✓`);
    } else if (b.dataset.mgGo !== undefined) {
      const into = Number(m.body.querySelector('[name=into]:checked')?.value);
      if (!into) return;
      withBusy(b, true);
      const { data: d, error: er } = await sb.rpc('order_merge', { p_cafe: cafe.id, p_from: o.id, p_into: into });
      withBusy(b, false);
      if (er) { err.textContent = errText(er); return; }
      m.close(); feed.reload();
      toast(`ضُمّ الطلب #${o.no} إلى الطلب #${d.no} ✓ · الإجمالي ${fmtPrice(d.total)} · اطبع ورقة مطبخ جديدة عند الحاجة`);
    }
  });
}

// ---------- العرض ----------
const FILTERS = [['active', 'الجارية'], ['new', 'جديد'], ['preparing', 'قيد التحضير'], ['ready', 'جاهز'], ['unpaid', '💵 غير مدفوع'], ['today', 'كل اليوم']];
function render() {
  $('[data-settings]').classList.toggle('hidden', !canManage());
  $('[data-paused]').classList.toggle('hidden', board.settings.accepting);
  const live = board.orders.filter((o) => ['new', 'preparing', 'ready'].includes(o.status));
  const count = (k) => (k === 'active' ? live.length : k === 'today' ? null : k === 'unpaid' ? (allDay() ? board.orders : live).filter(isUnpaid).length : live.filter((o) => o.status === k).length);
  $('[data-filters]').innerHTML = FILTERS.filter(([k]) => k !== 'unpaid' || canPay()).map(([k, label]) => {
    const n = count(k);
    return `<button class="btn btn-sm${view === k ? ' on' : ''}" type="button" role="tab" aria-selected="${view === k}" data-view="${k}">${label}${n ? ` <span class="badge num">${fmtNum(n)}</span>` : ''}</button>`;
  }).join('');

  let list = view === 'today' ? [...board.orders].reverse() : view === 'unpaid' ? board.orders.filter(isUnpaid) : view === 'active' ? live : live.filter((o) => o.status === view);
  if (!list.length) {
    $('[data-list]').innerHTML = view === 'unpaid'
      ? '<div class="state"><div style="font-size:40px">✅</div><h3>كل طلبات اليوم مدفوعة</h3><p>تظهر هنا الطلبات التي لم تُدفع بعد.</p></div>'
      : `<div class="state"><div style="font-size:40px">🧾</div><h3>${view === 'today' ? 'لا توجد طلبات اليوم بعد' : 'لا توجد طلبات حالياً'}</h3>
      <p>تظهر هنا طلبات منيو الطاولات تلقائياً مع صوت تنبيه.</p></div>`;
    return;
  }
  if (view === 'today') {
    const sum = board.orders.filter((o) => o.status !== 'cancelled').reduce((a, o) => a + Number(o.total), 0);
    list = list.slice();
    const paid = board.orders.filter((o) => o.paid && o.status !== 'cancelled').reduce((a, o) => a + Number(o.total), 0);
    $('[data-list]').innerHTML = `<p class="muted" style="margin-bottom:12px">${fmtNum(board.orders.length)} طلب اليوم · مجموع غير الملغى: <b class="num">${esc(fmtPrice(sum))}</b>${canPay() ? ` · المقبوض: <b class="num">${esc(fmtPrice(paid))}</b>` : ''}</p>
      <div class="orders-grid">${list.map(card).join('')}</div>`;
  } else {
    $('[data-list]').innerHTML = `<div class="orders-grid">${list.map(card).join('')}</div>`;
  }
}

function card(o) {
  const live = ['new', 'preparing', 'ready'].includes(o.status);
  const mins = minutesSince(o.created_at);
  const cls = o.status === 'new' || o.status === 'preparing' ? (mins >= LATE_MIN ? 'late' : mins >= LATE_MIN * 0.7 ? 'warn' : '') : '';
  const st = STATUS[o.status];
  const acts = {
    new: `<button class="btn btn-gold" data-to="preparing" type="button">قبول 👨‍🍳</button><button class="btn btn-ok" data-to="ready" type="button">جاهز ✓</button>`,
    preparing: `<button class="btn btn-ok" data-to="ready" type="button">جاهز ✓</button>`,
    ready: `<button class="btn btn-gold" data-to="done" type="button">تم التسليم ✓</button>`,
  }[o.status] || '';
  return `<article class="order ${cls}${fresh.has(o.id) ? ' is-new' : ''}${live ? '' : ' off'}" data-id="${o.id}">
    <div class="order-head">
      <b>${esc(orderPlace(o))}</b>
      <span class="muted num" style="font-size:13px">#${fmtNum(o.no)} · ${esc(fmtTime(o.created_at))}</span>
      <span class="timer num" ${o.status === 'new' || o.status === 'preparing' ? `data-since="${esc(o.created_at)}"` : ''}>${o.status === 'new' || o.status === 'preparing' ? elapsed(o.created_at) : '✓'}</span>
    </div>
    <div class="order-body">
      ${linesHTML(o, true)}
      ${o.note ? `<div class="order-line"><span class="note">📝 ${esc(o.note)}</span></div>` : ''}
      ${o.card ? `<div class="order-line muted">🎟️ ${esc(o.card.name || o.card.phone)}${o.card.stamped ? ' · خُتمت ✓' : ''}</div>` : ''}
      ${o.phone ? `<div class="order-line muted">📞 <a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a></div>` : ''}
      ${o.status === 'cancelled' && o.cancel_reason ? `<div class="order-line muted">سبب الإلغاء: ${esc(o.cancel_reason)}</div>` : ''}
      ${pending.has(o.id) ? `<div class="order-line pending-req">⏳ بانتظار الموافقة: ${esc(pending.get(o.id).summary)}<small class="muted"> · ${esc(pending.get(o.id).by)}</small></div>` : ''}
    </div>
    <div class="order-foot">
      <span class="badge ${st.badge}">${st.label}</span>
      ${canPay() && o.status !== 'cancelled' ? (o.paid ? `<span class="badge badge-paid">مدفوع ${esc(METHODS[o.pay_method] || '')}</span>` : '<span class="badge badge-unpaid">غير مدفوع</span>') : ''}
      <b class="num" style="margin-inline-start:auto">${esc(fmtPrice(o.total))}</b>
    </div>
    ${live || o.status === 'done' ? `<div class="order-foot">${live ? acts : ''}
      ${canPay() && isUnpaid(o) ? '<button class="btn btn-add" data-pay type="button">💵 دفع</button>' : ''}
      ${canPay() && o.paid && canManage() && o.status !== 'cancelled' ? '<button class="btn btn-sm btn-ghost" data-unpay type="button">تراجع عن الدفع</button>' : ''}
      ${(live || o.status === 'done') && !pending.has(o.id) ? '<button class="btn btn-sm btn-ghost" data-cancel type="button" aria-label="إلغاء الطلب">إلغاء</button>' : ''}</div>` : ''}
    ${o.status !== 'cancelled' ? `<div class="order-foot order-print">
      <button class="btn btn-sm btn-ghost" data-ticket type="button">🎫 ${o.ticket_at ? 'نسخة ورقة المطبخ' : 'ورقة المطبخ'}</button>
      <button class="btn btn-sm btn-ghost" data-invoice type="button">🧾 ${o.printed_at ? 'نسخة الفاتورة' : 'الفاتورة'}</button>
      ${!o.paid && !pending.has(o.id) ? '<button class="btn btn-sm btn-ghost" data-edit type="button">✏️ تعديل</button>' : ''}
      <button class="btn btn-sm btn-ghost" data-move type="button">🔀 ${o.paid ? 'نقل' : 'نقل / دمج'}</button></div>` : ''}
    ${o.status === 'cancelled' && o.merged_into ? `<div class="order-foot"><span class="muted">ضُمّ إلى الطلب #${fmtNum(o.merged_into)}</span></div>` : ''}
  </article>`;
}

/** المؤقتات كل ثانية بلا إعادة رسم */
function paintCalls(freshIds = []) {
  const box = $('[data-calls]');
  if (!box) return;
  const open = callsData.calls.filter((c) => !c.done_at);
  box.classList.toggle('hidden', !open.length);
  box.innerHTML = open.length ? `<h3 class="list-title">🛎️ نداءات الطاولات <span class="badge badge-gold num">${fmtNum(open.length)}</span></h3>
    <div class="calls-list">${open.map((c) => callHTML(c, { fresh: freshIds.includes(c.id) })).join('')}</div>` : '';
}
async function closeCall(b) {
  const id = Number(b.closest('[data-call]').dataset.call);
  withBusy(b, true);
  try {
    await callDone(cafe.id, id);
    callsData.calls = callsData.calls.map((c) => (c.id === id ? { ...c, done_at: new Date().toISOString() } : c));
    paintCalls();
  } catch (e) { toast(errText(e), true); withBusy(b, false); }
}

function tick() {
  tickCalls(root);
  document.querySelectorAll('.order [data-since]').forEach((el) => {
    el.textContent = elapsed(el.dataset.since);
    const m = minutesSince(el.dataset.since), c = el.closest('.order');
    c.classList.toggle('late', m >= LATE_MIN);
    c.classList.toggle('warn', m < LATE_MIN && m >= LATE_MIN * 0.7);
  });
}

// ---------- تغيير الحالة ----------
async function change(btn, id, to, reason = '') {
  withBusy(btn, true);
  try {
    const o = await setStatus(cafe.id, id, to, reason);
    const i = board.orders.findIndex((x) => x.id === id);
    if (i >= 0) board.orders[i] = o;
    fresh.delete(id);
    render();
    if (to === 'done') toast(`سُلّم الطلب #${o.no} ✓${canPay() && !o.paid ? ' · لم يُدفع بعد' : ''}`);
    else if (to === 'cancelled') toast(`أُلغي الطلب #${o.no}`);
  } catch (e) { toast(errText(e), true); withBusy(btn, false); }
}
// ---------- الدفع ----------
async function pay(id) {
  const o = board.orders.find((x) => x.id === id);
  const done = await payDialog(cafe, o);
  if (!done) return;
  const i = board.orders.findIndex((x) => x.id === id);
  if (i >= 0) board.orders[i] = done;
  render(); toast(`دُفع الطلب #${done.no} ✓`);
  if (done.print) invoice(null, done.id, { got: done.got, change: done.change });
}
async function unpay(btn, id) {
  withBusy(btn, true);
  const { data, error } = await sb.rpc('order_unpay', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); withBusy(btn, false); return; }
  const i = board.orders.findIndex((x) => x.id === id);
  if (i >= 0) board.orders[i] = data;
  render(); toast(`أُلغي دفع الطلب #${data.no}`);
}

async function cancelOrder(id) {
  const o = board.orders.find((x) => x.id === id);
  if (!o) return;
  const paidNote = o.paid ? `الطلب مدفوع (${esc(fmtPrice(o.total))}). الإلغاء يعني أنك أعدت المبلغ إلى الزبون، ويُحذف من مبيعات الوردية.` : '';
  // الكاشير بعد ربع ساعة (أو طلب مطبوع/مدفوع/جاهز): طلب موافقة
  if (!canManage() && !orderDirect(o)) {
    const why = await askReason(`طلب إلغاء الطلب #${o.no}`, { label: 'سبب الإلغاء', note: `⏳ إلغاء هذا الطلب يحتاج إلى موافقة المالك أو المدير.${paidNote ? `<br>${paidNote}` : ''}` });
    if (!why) return;
    if (await requestApproval(cafe.id, 'order_cancel', id, {}, why)) loadPending();
    return;
  }
  const why = await askReason(`إلغاء الطلب #${o.no}`, { label: 'سبب الإلغاء', ok: 'إلغاء الطلب', danger: true, note: paidNote, optional: orderDirect(o) });
  if (why === null) return;
  try {
    const d = await setStatus(cafe.id, id, 'cancelled', why);
    replace(d);
    toast(`أُلغي الطلب #${o.no}`);
  } catch (e) { toast(errText(e), true); }
}

// ---------- طلب جديد: نقطة البيع بعمودين (kit/pos-kit.js) ----------
let pos = null, opening = false;
async function newOrder() {
  // ننتظر الإعدادات أولاً (حتى ٤ ثوانٍ، فقد لا يوجد اتصال ولا نسخة محفوظة)
  if (opening) return;
  opening = true;
  await Promise.race([boardReady, new Promise((r) => setTimeout(r, 4000))]);
  opening = false;
  const host = $('[data-pos-view]'), list = $('[data-orders-view]');
  host.innerHTML = '';
  const el = document.createElement('div');
  host.append(el);
  list.classList.add('hidden'); host.classList.remove('hidden');
  window.scrollTo(0, 0);
  pos = mountPOS(el, {
    cafe, settings: board.settings, canPay: canPay(),
    onBack: closePOS,
    onQueued: (it) => { if (autoPrintOn()) printQueued(it); paintOutbox(); },
    onSent: async (o, andPay) => {
      if (!board.orders.some((x) => x.id === o.id)) board.orders.push(o);
      render(); feed.reload();
      if (!andPay) return;
      const done = await payDialog(cafe, o);
      if (done) {
        toast(`دُفع الطلب #${done.no} ✓`);
        if (done.print) await printInvoice(cafe.id, done);
        feed.reload();
      }
    },
  });
}
function closePOS() {
  pos?.close(); pos = null;
  $('[data-pos-view]').classList.add('hidden'); $('[data-pos-view]').innerHTML = '';
  $('[data-orders-view]').classList.remove('hidden');
  render();
}

// ---------- الإعدادات وأكواد الطاولات ----------
function openSettings() {
  const s = board.settings;
  const m = openModal('⚙️ الطاولات والإعدادات', `<form data-set-form novalidate>
    <div class="field"><label for="st-tables">عدد الطاولات</label><input class="input num" id="st-tables" name="tables" inputmode="numeric" dir="ltr" value="${s.tables}"></div>
    <label class="check" style="margin-bottom:10px"><input type="checkbox" name="accepting" ${s.accepting ? 'checked' : ''}> استقبال الطلبات من المنيو (يطلب الزبون من جواله)</label><br>
    <label class="check" style="margin-bottom:10px"><input type="checkbox" name="takeaway" ${s.takeaway ? 'checked' : ''}> الطلب السفري من المنيو (بالاسم ورقم الجوال)</label><br>
    <label class="check" style="margin-bottom:14px"><input type="checkbox" name="cashierPrice" ${s.cashier_price ? 'checked' : ''}> يستطيع الكاشير تغيير سعر صنف في الطلب وإضافة سطر يدوي (يُسجَّل في سجل التتبع)</label>
    <fieldset class="calls-set"><legend>أزرار النداء في منيو الطاولة</legend>
      <label class="check"><input type="checkbox" name="cWaiter" ${callsData.settings.waiter ? 'checked' : ''}> ✋ نداء الكرسون</label>
      <label class="check"><input type="checkbox" name="cBill" ${callsData.settings.bill ? 'checked' : ''}> 🧾 طلب الحساب</label>
      <label class="check"><input type="checkbox" name="cCharcoal" ${callsData.settings.charcoal ? 'checked' : ''}> 🔥 تغيير الفحم (للمقاهي التي تقدّم الأراكيل)</label>
      <small class="muted">تظهر النداءات هنا وفي «شاشة الصالة» لعمّال الصالة (يدخلون برمز من «الرواتب»).</small>
    </fieldset>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit">💾 حفظ</button>
  </form>
  <hr style="border:0;border-top:1px dashed var(--line);margin:18px 0">
  <h3 style="color:var(--gold);font-size:16px;margin-bottom:6px">رموز QR للطاولات</h3>
  <p class="muted" style="margin-bottom:10px">لكل طاولة رمز برقمها: يمسحه الزبون ويطلب، ويصلك الطلب مكتوباً عليه رقم الطاولة واسمها.</p>
  <div class="row"><button class="btn" type="button" data-table-names>🏷️ أسماء الطاولات وإيقافها</button>
    <button class="btn" type="button" data-print-tables>🖨️ طباعة رموز الطاولات (${fmtNum(s.tables)})</button>
    <button class="btn" type="button" data-print-takeaway>🖨️ رمز السفري / المنيو العام</button></div>`);
  const f = m.body.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = parseNumber(f.tables.value);
    if (n === null || n > 200) { $('.form-error', f).textContent = 'عدد الطاولات من 0 إلى 200.'; f.tables.focus(); return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    let { error } = await sb.rpc('order_settings_save', { p_cafe: cafe.id, p_tables: n, p_accepting: f.accepting.checked, p_takeaway: f.takeaway.checked });
    if (!error && f.cashierPrice.checked !== !!s.cashier_price) ({ error } = await sb.rpc('order_price_setting', { p_cafe: cafe.id, p_allow: f.cashierPrice.checked }));
    const cs = { waiter: f.cWaiter.checked, charcoal: f.cCharcoal.checked, bill: f.cBill.checked };
    if (!error && ['waiter', 'charcoal', 'bill'].some((k) => cs[k] !== !!callsData.settings[k])) {
      ({ error } = await sb.rpc('calls_settings_save', { p_cafe: cafe.id, p_waiter: cs.waiter, p_charcoal: cs.charcoal, p_bill: cs.bill }));
      if (!error) callsData.settings = cs;
    }
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    board.settings = { ...board.settings, tables: n, accepting: f.accepting.checked, takeaway: f.takeaway.checked, cashier_price: f.cashierPrice.checked };
    m.close(); toast('حُفظت الإعدادات ✓'); render();
  });
  m.body.querySelector('[data-print-tables]').addEventListener('click', async (e) => {
    const n = board.settings.tables;
    if (!n) { toast('حدّد عدد الطاولات أولاً.', true); return; }
    withBusy(e.target, true);
    const cards = [];
    for (let t = 1; t <= n; t++) {
      if (!tableOff(t)) cards.push(await qrCard(cafe, tableUrl(t), { line: 'امسح الرمز واطلب من طاولتك', badge: `طاولة ${t}`, sub: tableLabel(t) }));
    }
    withBusy(e.target, false);
    await printCards(cards);
  });
  m.body.querySelector('[data-table-names]').addEventListener('click', () => { m.close(); openTableNames(); });
  m.body.querySelector('[data-print-takeaway]').addEventListener('click', async () => {
    const cv = await qrCard(cafe, tableUrl(0), { line: board.settings.takeaway ? 'امسح الرمز واطلب سفري' : 'امسح الرمز لعرض المنيو' });
    await printCards([cv, cv, cv, cv]);
  });
}

// ---------- أسماء الطاولات وإيقافها ----------
function openTableNames() {
  const n = board.settings.tables;
  if (!n) { toast('حدّد عدد الطاولات أولاً من «الطاولات والإعدادات».', true); return; }
  const m = openModal('🏷️ أسماء الطاولات', `<form data-tn-form novalidate>
    <p class="muted" style="margin-bottom:10px">اسم اختياري يظهر بجانب الرقم في كل مكان: عند الزبون، وفي الطلبات والمطبخ والنداءات والفاتورة. مثل «الشرفة» أو «VIP».
      الطاولة الموقوفة لا يطلب منها الزبون ولا ينادي، ويبقى رقمها محفوظاً.</p>
    <div class="tn-list">${Array.from({ length: n }, (_, i) => i + 1).map((t) => `<div class="tn-row${tableOff(t) ? ' off' : ''}" data-tn="${t}">
      <b class="tn-no num">${fmtNum(t)}</b>
      <input class="input" name="l${t}" maxlength="40" value="${esc(tableLabel(t))}" placeholder="اسم اختياري" aria-label="اسم الطاولة ${fmtNum(t)}">
      <label class="check tn-on"><input type="checkbox" name="a${t}" ${tableOff(t) ? '' : 'checked'}> تعمل</label></div>`).join('')}</div>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit" style="margin-top:12px">💾 حفظ</button></form>`);
  const f = m.body.querySelector('form');
  f.addEventListener('change', (e) => {
    if (e.target.type === 'checkbox') e.target.closest('.tn-row').classList.toggle('off', !e.target.checked);
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rows = Array.from({ length: n }, (_, i) => i + 1).map((t) => ({ no: t, label: f[`l${t}`].value.trim(), active: f[`a${t}`].checked }));
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('tables_save', { p_cafe: cafe.id, p_rows: rows });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    const list = rows.filter((r) => r.label || !r.active).map((r) => ({ no: r.no, label: r.label || null, active: r.active }));
    board.settings = { ...board.settings, table_list: list };
    setTables(list);
    m.close(); toast('حُفظت أسماء الطاولات ✓'); render(); feed.reload();
  });
}

// ---------- الأحداث ----------
document.addEventListener('click', (e) => {
  if (!root || !root.contains(e.target) || e.target.closest('[data-pos-view]')) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.closest('[data-ref]') || b.dataset.obFlush !== undefined) { outboxClick(e); return; }
  if (b.dataset.callDone !== undefined) { closeCall(b); return; }
  const id = Number(b.closest('[data-id]')?.dataset.id);
  if (b.dataset.view) {
    const was = view; view = b.dataset.view;
    if ((was === 'today' || was === 'unpaid') !== allDay()) feed.reload();
    render();
  } else if (b.dataset.to) change(b, id, b.dataset.to);
  else if (b.dataset.cancel !== undefined) cancelOrder(id);
  else if (b.dataset.pay !== undefined) pay(id);
  else if (b.dataset.unpay !== undefined) unpay(b, id);
  else if (b.dataset.ticket !== undefined) ticket(b, id);
  else if (b.dataset.invoice !== undefined) invoice(b, id);
  else if (b.dataset.edit !== undefined) editOrder(id);
  else if (b.dataset.move !== undefined) moveOrder(id);
  else if (b.dataset.newOrder !== undefined) newOrder();
  else if (b.dataset.settings !== undefined) openSettings();
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
