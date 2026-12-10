// =========================================================
// تطبيق PrimeView — أداة «الصندوق والورديات» بتصميم ديلي دوز
// فتح الوردية برصيد البداية، المبيعات حسب طريقة الدفع، المصاريف، وإغلاق الوردية بعدّ الدرج.
// الحسابات كلها بالقاعدة (pv_0007)؛ هون الواجهة بس.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber, registerSW } from './core.js';
import { bootTool, openModal, confirmDialog, withBusy } from './kit/kit.js';
import { fmtTime } from './kit/orders-kit.js';
import { onCafeChanges } from './kit/pay-kit.js';
import { printShift, startPrintLog } from './kit/print-kit.js';
import { expenseDirect, askReason, requestApproval, editExpenseDialog, pendingRequests, approvalsBadge } from './kit/approvals-kit.js';

let cafe = null, root = null, cur = null, past = null, pendingExp = new Map(), badge = null;
const canPrint = () => !!cafe?.modules?.orders;   // الطباعة جزء من أداة الطلبات
const boss = () => ['owner', 'manager'].includes(cur?.role);
const fmtWhen = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const dayOf = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus' }).format(new Date(ts));
const sameDay = (a, b) => dayOf(a) === dayOf(b);
const CATS = ['مواد أولية', 'رواتب', 'إيجار', 'كهرباء وماء', 'صيانة', 'تنظيف', 'نقل', 'غير ذلك'];
const diffHTML = (d) => (d === 0 ? '<span class="pct-text ok">مطابق ✓</span>'
  : `<span class="pct-text ${d > 0 ? 'warn' : 'danger'} num">${d > 0 ? 'زيادة' : 'نقص'} ${esc(fmtPrice(Math.abs(d)))}</span>`);

async function start() {
  const r = await bootTool({ sb, active: 'cash', title: '💰 الصندوق والورديات', module: 'accounting', label: 'المحاسبة والورديات' });
  if (!r) return;
  ({ cafe, root } = r);
  $('#top-actions').innerHTML = '<span class="conn" id="conn" title="التحديث اللحظي"></span>';
  if (canPrint()) startPrintLog();
  badge = approvalsBadge(cafe, $('#top-actions'));
  root.innerHTML = '<div data-body><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>';
  await load();
  onCafeChanges(cafe.id, load, { onConn: (s) => { const c = $('#conn'); if (c) c.className = `conn ${s}`; } });
}

let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  try {
    const { data, error } = await sb.rpc('shift_current', { p_cafe: cafe.id });
    if (error) throw error;
    cur = data;
    pendingExp = new Map((await pendingRequests(cafe.id)).filter((r) => r.expense_id).map((r) => [r.expense_id, r]));
    badge?.refresh();
    if (boss()) {
      const { data: h, error: he } = await sb.rpc('shifts_list', { p_cafe: cafe.id, p_limit: 30 });
      if (!he) past = h;
    }
    render();
  } catch (e) {
    if (!cur) $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(e))}</p></div>`;
    else toast(errText(e), true);
  } finally { loading = false; }
}

function render() {
  const s = cur.shift;
  const head = `<div class="page-head"><h2>الصندوق</h2>
    <div class="row">
      <button class="btn" type="button" data-expense>+ مصروف</button>
      ${s ? '<button class="btn btn-red" type="button" data-close-shift>🔒 إغلاق الوردية</button>' : ''}
    </div></div>`;
  let body;
  if (!s) {
    const last = past?.[0];
    body = `<section class="panel shift-open">
      <div class="field"><label for="op-cash">💵 النقد الموجود في الدرج الآن (رصيد البداية)</label>
        <input class="input num" id="op-cash" inputmode="numeric" dir="ltr" placeholder="0" value="${last ? esc(fmtNum(last.counted_cash)) : ''}"></div>
      <button class="btn btn-add" type="button" data-open-shift>▶ فتح الوردية</button>
      <p class="muted field-wide">لا توجد وردية مفتوحة. افتح وردية لتتمكن من قبض الطلبات وتسجيل مصاريف من الدرج.${last ? ` أُغلقت آخر وردية وفي الدرج <b class="num">${esc(fmtPrice(last.counted_cash))}</b>.` : ''}</p>
      <p class="form-error" role="alert"></p>
    </section>`;
  } else {
    body = `<p class="muted" style="margin-bottom:12px">🟢 وردية مفتوحة من <b>${esc(fmtWhen(s.opened_at))}</b> · فتحها <b>${esc(s.opened_by)}</b> · ${fmtNum(s.orders)} طلب مدفوع</p>
      ${cur.unpaid ? `<p class="note">⚠️ يوجد ${fmtNum(cur.unpaid)} طلب من اليوم لم يُدفع بعد. <a href="orders.html?view=unpaid">انتقل إلى الطلبات ←</a></p>` : ''}
      <div class="kpis">
        <div class="kpi"><small>رصيد البداية</small><b class="num">${esc(fmtPrice(s.opening_cash))}</b></div>
        <div class="kpi ok"><small>💵 مبيعات نقدية</small><b class="num">${esc(fmtPrice(s.cash))}</b></div>
        <div class="kpi"><small>💳 بطاقة</small><b class="num">${esc(fmtPrice(s.card))}</b></div>
        <div class="kpi"><small>📲 تحويل</small><b class="num">${esc(fmtPrice(s.transfer))}</b></div>
        <div class="kpi danger"><small>مصاريف من الدرج</small><b class="num">${esc(fmtPrice(s.drawer_expenses))}</b></div>
        <div class="kpi gold"><small>المتوقع في الدرج الآن</small><b class="num">${esc(fmtPrice(s.expected_cash))}</b></div>
      </div>
      <p class="muted" style="margin:-6px 0 18px">مجموع مبيعات الوردية: <b class="num">${esc(fmtPrice(s.sales))}</b></p>
      <section class="section"><h3>مصاريف الوردية</h3>${expensesTable(cur.expenses)}</section>`;
  }
  root.innerHTML = head + `<div data-body>${body}${historyHTML()}</div>`;
}

function expensesTable(list) {
  if (!list.length) return '<p class="muted">لا توجد مصاريف في هذه الوردية.</p>';
  return `<div class="table-wrap"><table class="data"><thead><tr><th>الوقت</th><th>النوع</th><th>المبلغ</th><th>من الدرج؟</th><th>الموظف</th><th></th></tr></thead><tbody>
    ${list.map((e) => `<tr data-exp="${e.id}"><td class="num">${esc(fmtTime(e.at))}</td>
      <td class="wrap"><b>${esc(e.category)}</b>${e.note ? `<br><small class="muted">${esc(e.note)}</small>` : ''}</td>
      <td class="num">${esc(fmtPrice(e.amount))}</td><td>${e.from_drawer ? 'نعم' : 'لا'}</td><td>${esc(e.by)}</td>
      <td>${pendingExp.has(e.id) ? `<span class="badge badge-warn" title="${esc(pendingExp.get(e.id).summary)}">⏳ بانتظار الموافقة</span>`
        : `<div class="row" style="flex-wrap:nowrap;gap:4px"><button class="btn btn-sm btn-ghost" type="button" data-edit-exp aria-label="تعديل المصروف">✏️</button>
          <button class="btn btn-sm btn-ghost" type="button" data-del-exp aria-label="حذف المصروف">🗑️</button></div>`}</td></tr>`).join('')}
    </tbody></table></div>`;
}

function historyHTML() {
  if (!boss()) return '';
  if (!past?.length) return '<section class="section"><h3>الورديات السابقة</h3><p class="muted">لا توجد ورديات مغلقة بعد.</p></section>';
  return `<section class="section"><h3>الورديات السابقة</h3><div class="table-wrap"><table class="data"><thead><tr>
      <th>الفتح</th><th>الإغلاق</th><th>البداية</th><th>المبيعات</th><th>المتوقع في الدرج</th><th>المعدود</th><th>الفرق</th>${canPrint() ? '<th></th>' : ''}</tr></thead><tbody>
    ${past.map((h) => `<tr data-shift="${h.id}"><td>${esc(fmtWhen(h.opened_at))}<br><small class="muted">${esc(h.opened_by)}</small></td>
      <td>${esc(sameDay(h.opened_at, h.closed_at) ? fmtTime(h.closed_at) : fmtWhen(h.closed_at))}<br><small class="muted">${esc(h.closed_by)}</small></td>
      <td class="num">${esc(fmtPrice(h.opening_cash))}</td><td class="num">${esc(fmtPrice(h.sales))}</td>
      <td class="num">${esc(fmtPrice(h.expected_cash))}</td><td class="num">${esc(fmtPrice(h.counted_cash))}</td>
      <td>${diffHTML(h.diff)}${h.note ? `<br><small class="muted">${esc(h.note)}</small>` : ''}</td>
      ${canPrint() ? '<td><button class="btn btn-sm btn-ghost" type="button" data-print-shift aria-label="اطبع تقرير الوردية">🖨️</button></td>' : ''}</tr>`).join('')}
    </tbody></table></div></section>`;
}

// ---------- الوردية ----------
async function openShift(btn) {
  const v = parseNumber($('#op-cash').value || '0'), err = $('.shift-open .form-error');
  if (v === null) { err.textContent = 'اكتب المبلغ بالأرقام.'; $('#op-cash').focus(); return; }
  withBusy(btn, true);
  const { error } = await sb.rpc('shift_open', { p_cafe: cafe.id, p_opening: v });
  withBusy(btn, false);
  if (error) { err.textContent = errText(error); return; }
  toast('فُتحت الوردية ✓'); load();
}

function closeShift() {
  const s = cur.shift;
  const m = openModal('🔒 إغلاق الوردية', `<form novalidate>
    <ul class="mini-list" style="margin-bottom:12px">
      <li><span>رصيد البداية</span><b class="num">${esc(fmtPrice(s.opening_cash))}</b></li>
      <li><span>+ مبيعات نقدية</span><b class="num">${esc(fmtPrice(s.cash))}</b></li>
      <li><span>− مصاريف من الدرج</span><b class="num">${esc(fmtPrice(s.drawer_expenses))}</b></li>
      <li><span><b>المتوقع في الدرج</b></span><b class="num" style="color:var(--gold)">${esc(fmtPrice(s.expected_cash))}</b></li>
    </ul>
    ${cur.unpaid ? `<p class="note">⚠️ يوجد ${fmtNum(cur.unpaid)} طلب لم يُدفع بعد. إذا قبضت ثمنها فسجّل الدفع قبل الإغلاق.</p>` : ''}
    <div class="field"><label for="cl-count">عُدّ النقد في الدرج واكتب المبلغ</label><input class="input num" id="cl-count" name="count" inputmode="numeric" dir="ltr" required></div>
    <div class="pay-change hidden" data-diff></div>
    <div class="field"><label for="cl-note">ملاحظة (اختياري)</label><input class="input" id="cl-note" name="note" maxlength="200" placeholder="مثلاً: سُحب 50,000 للبنك"></div>
    ${canPrint() ? '<label class="check" style="margin-bottom:10px"><input type="checkbox" name="print" checked> 🖨️ اطبع تقرير الوردية بعد الإغلاق</label>' : ''}
    <p class="form-error" role="alert"></p>
    <button class="btn btn-red" type="submit" style="width:100%">إغلاق الوردية</button></form>`);
  const f = m.body.querySelector('form'), box = m.body.querySelector('[data-diff]');
  f.count.addEventListener('input', () => {
    const v = parseNumber(f.count.value);
    if (v === null) { box.classList.add('hidden'); return; }
    const d = v - s.expected_cash;
    box.classList.remove('hidden'); box.classList.toggle('bad', d !== 0);
    box.textContent = d === 0 ? 'الدرج مطابق ✓' : `${d > 0 ? 'زيادة' : 'نقص'} ${fmtPrice(Math.abs(d))}`;
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = parseNumber(f.count.value), err = $('.form-error', f);
    if (v === null) { err.textContent = 'اكتب المبلغ الذي عددته.'; f.count.focus(); return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { data, error } = await sb.rpc('shift_close', { p_cafe: cafe.id, p_counted: v, p_note: f.note.value.trim() });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    m.close();
    if (f.print?.checked) printShift(cafe.id, data);
    toast(data.diff === 0 ? 'أُغلقت الوردية ✓ الدرج مطابق' : `أُغلقت الوردية · ${data.diff > 0 ? 'زيادة' : 'نقص'} ${fmtPrice(Math.abs(data.diff))}`);
    load();
  });
}

// ---------- المصاريف ----------
function addExpense() {
  const open = !!cur.shift;
  const m = openModal('+ مصروف', `<form novalidate>
    <div class="field"><label for="ex-amount">المبلغ</label><input class="input num" id="ex-amount" name="amount" inputmode="numeric" dir="ltr" required></div>
    <div class="field"><label for="ex-cat">النوع</label><input class="input" id="ex-cat" name="cat" maxlength="40" placeholder="اختر أو اكتب">
      <div class="chips" style="justify-content:flex-start">${CATS.map((c) => `<button class="btn btn-sm" type="button" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
    <div class="field"><label for="ex-note">ملاحظة (اختياري)</label><input class="input" id="ex-note" name="note" maxlength="200" placeholder="مثلاً: 10 كيلو حليب"></div>
    <label class="switch-row"><input type="checkbox" name="drawer" ${open ? 'checked' : 'disabled'}>
      <span><b>دُفع من درج النقد</b><small class="muted">${open ? 'يُخصم من المتوقع في الدرج لهذه الوردية.' : 'لا توجد وردية مفتوحة، لذا يُسجَّل المصروف من خارج الدرج.'}</small></span></label>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit" style="width:100%">💾 حفظ المصروف</button></form>`);
  const f = m.body.querySelector('form');
  m.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    f.cat.value = b.dataset.cat;
    m.body.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('btn-gold', x === b));
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = parseNumber(f.amount.value), cat = f.cat.value.trim(), err = $('.form-error', f);
    if (!amount) { err.textContent = 'اكتب المبلغ.'; f.amount.focus(); return; }
    if (!cat) { err.textContent = 'اختر نوع المصروف.'; f.cat.focus(); return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('expense_add', { p_cafe: cafe.id, p_amount: amount, p_category: cat, p_note: f.note.value.trim(), p_from_drawer: f.drawer.checked });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    m.close(); toast('سُجّل المصروف ✓'); load();
  });
}
async function delExpense(id) {
  const e = cur.expenses.find((x) => x.id === id);
  if (!e) return;
  // الكاشير: مصروفه هو خلال ربع ساعة لحاله، غير هيك بموافقة
  if (!boss() && !expenseDirect(e)) {
    const why = await askReason(`طلب حذف مصروف ${fmtPrice(e.amount)}`, { label: 'سبب الحذف', note: '⏳ حذف هذا المصروف يحتاج إلى موافقة المالك أو المدير.' });
    if (why && await requestApproval(cafe.id, 'expense_delete', id, {}, why)) load();
    return;
  }
  if (!await confirmDialog(`حذف مصروف «${e.category}» ${fmtPrice(e.amount)}؟`, 'حذف')) return;
  const { error } = await sb.rpc('expense_delete', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); return; }
  toast('حُذف المصروف'); load();
}
async function editExpense(id) {
  const e = cur.expenses.find((x) => x.id === id);
  if (e && await editExpenseDialog(cafe, e, CATS)) load();
}

document.addEventListener('click', (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.openShift !== undefined) openShift(b);
  else if (b.dataset.closeShift !== undefined) closeShift();
  else if (b.dataset.expense !== undefined) addExpense();
  else if (b.dataset.printShift !== undefined) {
    const h = past?.find((x) => String(x.id) === b.closest('[data-shift]').dataset.shift);
    if (h) { printShift(cafe.id, h); toast('أُرسل التقرير إلى الطابعة'); }
  } else if (b.dataset.editExp !== undefined) editExpense(Number(b.closest('[data-exp]').dataset.exp));
  else if (b.dataset.delExp !== undefined) delExpense(Number(b.closest('[data-exp]').dataset.exp));
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
