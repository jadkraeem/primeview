// =========================================================
// تطبيق PrimeView — أداة «الطلبات» (الكاشير) بتصميم ديلي دوز
// الطلبات اللحظية من منيو الطاولات والسفري، طلب من الكاونتر، إعدادات الطاولات وأكواد QR.
// الصلاحيات والأسعار بالقاعدة (pv_0006)؛ هون الواجهة بس.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber, registerSW } from './core.js';
import { bootTool, openModal, withBusy } from './kit/kit.js';
import { fmtTime, elapsed, minutesSince, LATE_MIN, STATUS, orderPlace, linesHTML, soundButton, beep, startOrdersFeed, setStatus } from './kit/orders-kit.js';
import { qrCard, printCards } from './kit/qr.js';
import { payDialog, METHODS } from './kit/pay-kit.js';
import { printKitchen, printInvoice, autoPrintOn, autoPrintButton, startPrintLog } from './kit/print-kit.js';
import { orderDirect, askReason, requestApproval, editOrderDialog, pendingRequests, approvalsBadge } from './kit/approvals-kit.js';

let cafe = null, root = null, feed = null;
let board = { role: 'owner', settings: { tables: 10, accepting: true, takeaway: true }, orders: [] };
let view = 'active';          // active | new | preparing | ready | unpaid | today
const fresh = new Set();
let pending = new Map();      // رقم الطلب ← طلب موافقة ناطر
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
  root.innerHTML = `
    <div class="page-head"><h2>الطلبات</h2>
      <div class="row">
        <button class="btn btn-add" type="button" data-new-order>+ طلب جديد</button>
        <button class="btn hidden" type="button" data-settings>⚙️ الطاولات والإعدادات</button>
      </div></div>
    <p class="note hidden" data-paused>⏸️ استقبال الطلبات من المنيو موقّف هلق. الزبون بيشوف المنيو بس. شغّله من «الإعدادات».</p>
    <div class="filters" data-filters role="tablist" aria-label="تصفية الطلبات"></div>
    <div data-list><div class="state"><div class="spinner"></div>جارٍ تحميل الطلبات…</div></div>`;
  feed = startOrdersFeed({
    cafeId: cafe.id,
    scope: () => (allDay() ? 'today' : 'active'),
    onData: (data, newIds) => {
      board = data;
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
  });
  setInterval(tick, 1000);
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

// ---------- العرض ----------
const FILTERS = [['active', 'الشغّالة'], ['new', 'جديد'], ['preparing', 'عم يتحضّر'], ['ready', 'جاهز'], ['unpaid', '💵 مو مدفوع'], ['today', 'كل اليوم']];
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
      ? '<div class="state"><div style="font-size:40px">✅</div><h3>كل طلبات اليوم مدفوعة</h3><p>الطلبات اللي لسا ما انقبضت بتطلع هون.</p></div>'
      : `<div class="state"><div style="font-size:40px">🧾</div><h3>${view === 'today' ? 'ما في طلبات اليوم لسا' : 'ما في طلبات هلق'}</h3>
      <p>الطلبات من منيو الطاولات بتطلع هون لحالها مع صوت تنبيه.</p></div>`;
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
      ${linesHTML(o)}
      ${o.note ? `<div class="order-line"><span class="note">📝 ${esc(o.note)}</span></div>` : ''}
      ${o.card ? `<div class="order-line muted">🎟️ ${esc(o.card.name || o.card.phone)}${o.card.stamped ? ' · انختم ✓' : ''}</div>` : ''}
      ${o.phone ? `<div class="order-line muted">📞 <a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a></div>` : ''}
      ${o.status === 'cancelled' && o.cancel_reason ? `<div class="order-line muted">سبب الإلغاء: ${esc(o.cancel_reason)}</div>` : ''}
      ${pending.has(o.id) ? `<div class="order-line pending-req">⏳ ناطر موافقة: ${esc(pending.get(o.id).summary)}<small class="muted"> · ${esc(pending.get(o.id).by)}</small></div>` : ''}
    </div>
    <div class="order-foot">
      <span class="badge ${st.badge}">${st.label}</span>
      ${canPay() && o.status !== 'cancelled' ? (o.paid ? `<span class="badge badge-paid">مدفوع ${esc(METHODS[o.pay_method] || '')}</span>` : '<span class="badge badge-unpaid">مو مدفوع</span>') : ''}
      <b class="num" style="margin-inline-start:auto">${esc(fmtPrice(o.total))}</b>
    </div>
    ${live || o.status === 'done' ? `<div class="order-foot">${live ? acts : ''}
      ${canPay() && isUnpaid(o) ? '<button class="btn btn-add" data-pay type="button">💵 دفع</button>' : ''}
      ${canPay() && o.paid && canManage() && o.status !== 'cancelled' ? '<button class="btn btn-sm btn-ghost" data-unpay type="button">تراجع عن الدفع</button>' : ''}
      ${(live || o.status === 'done') && !pending.has(o.id) ? '<button class="btn btn-sm btn-ghost" data-cancel type="button" aria-label="إلغاء الطلب">إلغاء</button>' : ''}</div>` : ''}
    ${o.status !== 'cancelled' ? `<div class="order-foot order-print">
      <button class="btn btn-sm btn-ghost" data-ticket type="button">🎫 ${o.ticket_at ? 'نسخة ورقة المطبخ' : 'ورقة المطبخ'}</button>
      <button class="btn btn-sm btn-ghost" data-invoice type="button">🧾 ${o.printed_at ? 'نسخة الفاتورة' : 'الفاتورة'}</button>
      ${!o.paid && !pending.has(o.id) ? '<button class="btn btn-sm btn-ghost" data-edit type="button">✏️ تعديل</button>' : ''}</div>` : ''}
  </article>`;
}

/** المؤقتات كل ثانية بلا إعادة رسم */
function tick() {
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
    if (to === 'done') toast(`الطلب #${o.no} انسلّم ✓${canPay() && !o.paid ? ' · لسا مو مدفوع' : ''}`);
    else if (to === 'cancelled') toast(`انلغى الطلب #${o.no}`);
  } catch (e) { toast(errText(e), true); withBusy(btn, false); }
}
// ---------- الدفع ----------
async function pay(id) {
  const o = board.orders.find((x) => x.id === id);
  const done = await payDialog(cafe, o);
  if (!done) return;
  const i = board.orders.findIndex((x) => x.id === id);
  if (i >= 0) board.orders[i] = done;
  render(); toast(`انقبض الطلب #${done.no} ✓`);
  if (done.print) invoice(null, done.id, { got: done.got, change: done.change });
}
async function unpay(btn, id) {
  withBusy(btn, true);
  const { data, error } = await sb.rpc('order_unpay', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); withBusy(btn, false); return; }
  const i = board.orders.findIndex((x) => x.id === id);
  if (i >= 0) board.orders[i] = data;
  render(); toast(`انلغى دفع الطلب #${data.no}`);
}

async function cancelOrder(id) {
  const o = board.orders.find((x) => x.id === id);
  if (!o) return;
  const paidNote = o.paid ? `الطلب مدفوع (${esc(fmtPrice(o.total))}). الإلغاء يعني إنك رجّعت المبلغ للزبون، وبينشال من مبيعات الوردية.` : '';
  // الكاشير بعد ربع ساعة (أو طلب مطبوع/مدفوع/جاهز): طلب موافقة
  if (!canManage() && !orderDirect(o)) {
    const why = await askReason(`طلب إلغاء الطلب #${o.no}`, { label: 'سبب الإلغاء', note: `⏳ إلغاء هالطلب بدو موافقة المالك أو المدير.${paidNote ? `<br>${paidNote}` : ''}` });
    if (!why) return;
    if (await requestApproval(cafe.id, 'order_cancel', id, {}, why)) loadPending();
    return;
  }
  const why = await askReason(`إلغاء الطلب #${o.no}`, { label: 'سبب الإلغاء', ok: 'إلغاء الطلب', danger: true, note: paidNote, optional: orderDirect(o) });
  if (why === null) return;
  try {
    const d = await setStatus(cafe.id, id, 'cancelled', why);
    replace(d);
    toast(`انلغى الطلب #${o.no}`);
  } catch (e) { toast(errText(e), true); }
}

// ---------- طلب جديد (كاونتر / طاولة / سفري) ----------
let menuCache = null;
async function newOrder() {
  const m = openModal('+ طلب جديد', '<div class="state"><div class="spinner"></div>جارٍ تحميل المنيو…</div>', { wide: true });
  const { data, error } = await sb.rpc('menu_admin', { p_cafe: cafe.id });
  if (error) { m.body.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
  menuCache = data;
  const cart = new Map();   // id → qty
  let kind = 'counter', q = '';
  const items = () => menuCache.items.filter((i) => i.available && (!q || i.name.toLowerCase().includes(q)));
  const nTables = Math.max(board.settings.tables, 1);
  m.body.innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <div class="seg" data-kind>${[['counter', 'كاونتر'], ['table', 'طاولة'], ['takeaway', 'سفري']].map(([k, l]) => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select class="input hidden" data-table style="width:auto" aria-label="رقم الطاولة">${Array.from({ length: nTables }, (_, i) => `<option value="${i + 1}">طاولة ${i + 1}</option>`).join('')}</select>
      <input class="input" data-name maxlength="40" placeholder="اسم الزبون (اختياري)" style="flex:1;min-width:140px">
    </div>
    <input class="input" type="search" data-q placeholder="ابحث عن صنف…" aria-label="ابحث عن صنف" style="margin-bottom:10px">
    <div class="pos-tiles" data-tiles style="max-height:38vh;overflow:auto"></div>
    <div class="card" style="margin-top:12px">
      <div data-ticket></div>
      <input class="input" data-note maxlength="200" placeholder="ملاحظة على الطلب (اختياري)" style="margin:10px 0">
      <p class="form-error" role="alert"></p>
      <div class="row"><button class="btn btn-add" type="button" data-send style="flex:1">إرسال للمطبخ ✓</button>
      ${canPay() ? '<button class="btn btn-gold" type="button" data-send data-and-pay style="flex:1">إرسال + دفع 💵</button>' : ''}</div>
    </div>`;
  const B = (s) => m.body.querySelector(s);
  const paint = () => {
    B('[data-tiles]').innerHTML = items().map((it) => `<button class="pos-tile" type="button" data-add="${it.id}">
      ${cart.get(it.id) ? `<span class="in-cart num">${fmtNum(cart.get(it.id))}</span>` : ''}<b>${esc(it.name)}</b><small class="num">${esc(fmtPrice(it.price))}</small></button>`).join('')
      || '<p class="muted">ما في أصناف متوفرة بهالاسم.</p>';
    const lines = [...cart].map(([id, n]) => ({ it: menuCache.items.find((x) => x.id === id), n }));
    const total = lines.reduce((a, l) => a + l.it.price * l.n, 0);
    B('[data-ticket]').innerHTML = lines.length ? `<ul class="mini-list">${lines.map((l) => `<li><span>${esc(l.it.name)}</span>
      <span class="row" style="gap:4px"><button class="btn btn-sm btn-icon" type="button" data-dec="${l.it.id}" aria-label="أنقص">−</button><b class="num">${fmtNum(l.n)}</b>
      <button class="btn btn-sm btn-icon" type="button" data-add="${l.it.id}" aria-label="زد">+</button></span></li>`).join('')}</ul>
      <div class="row" style="justify-content:space-between;margin-top:8px"><b>المجموع</b><b class="num pay-total" style="margin:0;font-size:22px">${esc(fmtPrice(total))}</b></div>`
      : '<p class="muted">اضغط على الأصناف لتضيفها للطلب.</p>';
    m.body.querySelectorAll('[data-send]').forEach((x) => { x.disabled = !lines.length; });
  };
  paint();
  B('[data-q]').addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); paint(); });
  m.body.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.k) {
      kind = b.dataset.k;
      m.body.querySelectorAll('[data-k]').forEach((x) => x.classList.toggle('on', x === b));
      B('[data-table]').classList.toggle('hidden', kind !== 'table');
    } else if (b.dataset.add) { const id = Number(b.dataset.add); cart.set(id, Math.min(50, (cart.get(id) || 0) + 1)); paint(); }
    else if (b.dataset.dec) { const id = Number(b.dataset.dec), n = (cart.get(id) || 0) - 1; if (n > 0) cart.set(id, n); else cart.delete(id); paint(); }
    else if (b.dataset.send !== undefined) {
      withBusy(b, true);
      const { data: o, error: err } = await sb.rpc('staff_place_order', {
        p_cafe: cafe.id, p_kind: kind, p_table: kind === 'table' ? Number(B('[data-table]').value) : null,
        p_name: B('[data-name]').value.trim(), p_note: B('[data-note]').value.trim(),
        p_lines: [...cart].map(([id, qty]) => ({ id, qty })),
      });
      withBusy(b, false);
      if (err) { B('.form-error').textContent = errText(err); return; }
      m.close(); toast(`انبعت الطلب #${o.no} للمطبخ ✓`);
      if (view !== 'today' && view !== 'active' && view !== 'new' && view !== 'unpaid') view = 'active';
      board.orders.push(o); render();
      feed.reload();
      if (b.dataset.andPay !== undefined) {
        const done = await payDialog(cafe, o);
        if (done) {
          toast(`انقبض الطلب #${done.no} ✓`);
          if (done.print) await printInvoice(cafe.id, done);
          feed.reload();
        }
      }
    }
  });
}

// ---------- الإعدادات وأكواد الطاولات ----------
function openSettings() {
  const s = board.settings;
  const m = openModal('⚙️ الطاولات والإعدادات', `<form data-set-form novalidate>
    <div class="field"><label for="st-tables">عدد الطاولات</label><input class="input num" id="st-tables" name="tables" inputmode="numeric" dir="ltr" value="${s.tables}"></div>
    <label class="check" style="margin-bottom:10px"><input type="checkbox" name="accepting" ${s.accepting ? 'checked' : ''}> استقبال الطلبات من المنيو (الزبون بيطلب من جواله)</label><br>
    <label class="check" style="margin-bottom:14px"><input type="checkbox" name="takeaway" ${s.takeaway ? 'checked' : ''}> السفري من المنيو (بالاسم ورقم الجوال)</label>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit">💾 حفظ</button>
  </form>
  <hr style="border:0;border-top:1px dashed var(--line);margin:18px 0">
  <h3 style="color:var(--gold);font-size:16px;margin-bottom:6px">أكواد QR للطاولات</h3>
  <p class="muted" style="margin-bottom:10px">كل طاولة إلها كود برقمها: الزبون بيمسحه وبيطلب، والطلب بيوصلك مكتوب عليه رقم الطاولة.</p>
  <div class="row"><button class="btn" type="button" data-print-tables>🖨️ طباعة أكواد الطاولات (${fmtNum(s.tables)})</button>
    <button class="btn" type="button" data-print-takeaway>🖨️ كود السفري / المنيو العام</button></div>`);
  const f = m.body.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = parseNumber(f.tables.value);
    if (n === null || n > 200) { $('.form-error', f).textContent = 'عدد الطاولات من 0 لـ 200.'; f.tables.focus(); return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('order_settings_save', { p_cafe: cafe.id, p_tables: n, p_accepting: f.accepting.checked, p_takeaway: f.takeaway.checked });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    board.settings = { tables: n, accepting: f.accepting.checked, takeaway: f.takeaway.checked };
    m.close(); toast('انحفظت الإعدادات ✓'); render();
  });
  m.body.querySelector('[data-print-tables]').addEventListener('click', async (e) => {
    const n = board.settings.tables;
    if (!n) { toast('حدّد عدد الطاولات أول.', true); return; }
    withBusy(e.target, true);
    const cards = [];
    for (let t = 1; t <= n; t++) cards.push(await qrCard(cafe, tableUrl(t), { line: 'امسح الكود واطلب من طاولتك', badge: `طاولة ${t}` }));
    withBusy(e.target, false);
    await printCards(cards);
  });
  m.body.querySelector('[data-print-takeaway]').addEventListener('click', async () => {
    const cv = await qrCard(cafe, tableUrl(0), { line: board.settings.takeaway ? 'امسح الكود واطلب سفري' : 'امسح الكود لتشوف المنيو' });
    await printCards([cv, cv, cv, cv]);
  });
}

// ---------- الأحداث ----------
document.addEventListener('click', (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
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
  else if (b.dataset.newOrder !== undefined) newOrder();
  else if (b.dataset.settings !== undefined) openSettings();
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
