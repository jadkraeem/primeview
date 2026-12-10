// =========================================================
// تطبيق PrimeView — أداة «سجل الطباعة» بتصميم ديلي دوز
// كل ورقة انبعتت للطابعة (فاتورة، ورقة مطبخ، تقرير وردية): مين طبعها، وإيمتى، وإذا كانت نسخة مكررة.
// السجل ما بينعدّل وما بينمسح. الكاشير بيشوف اليوم بس، المالك والمدير أي فترة لحد ٣ شهور.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, registerSW } from './core.js';
import { bootTool, openModal } from './kit/kit.js';
import { tableText } from './kit/tables-kit.js';
import { loadPrintSettings, previewThermal, getPaper, reprint, tplOf, startPrintLog } from './kit/print-kit.js';

let cafe = null, root = null, rows = [], kind = '', q = '';
const TZ = 'Asia/Damascus';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const fmtWhen = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const boss = () => ['owner', 'manager'].includes(cafe.role);
const KIND = { invoice: '🧾 فاتورة', kitchen: '🎫 ورقة مطبخ', shift: '💰 تقرير وردية' };

async function start() {
  const r = await bootTool({ sb, active: 'printlog', title: '🗂️ سجل الطباعة', module: 'orders', label: 'سجل الطباعة' });
  if (!r) return;
  ({ cafe, root } = r);
  const d = today();
  root.innerHTML = `<div class="page-head"><h2>سجل الطباعة</h2></div>
    <section class="panel">
      ${boss() ? `<div class="field"><label for="pl-from">من</label><input class="input" type="date" id="pl-from" value="${d}" max="${d}"></div>
        <div class="field"><label for="pl-to">إلى</label><input class="input" type="date" id="pl-to" value="${d}" max="${d}"></div>
        <button class="btn btn-add" type="button" data-load>عرض</button>` : '<p class="muted field-wide">تظهر لك طبعات اليوم. السجل الكامل للمالك والمدير.</p>'}
      <div class="field field-wide"><label>النوع</label><div class="seg">
        <button type="button" class="on" data-kind="">الكل</button>${Object.entries(KIND).map(([k, l]) => `<button type="button" data-kind="${k}">${l}</button>`).join('')}</div></div>
      <div class="field"><label for="pl-q">بحث برقم الطلب أو الاسم</label><input class="input" id="pl-q" type="search" placeholder="مثلاً: 12"></div>
      <p class="form-error" role="alert"></p>
    </section>
    <div data-body><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>`;
  startPrintLog();
  loadPrintSettings(cafe.id).catch(() => {});
  load();
}

async function load() {
  const err = $('.panel .form-error');
  err.textContent = '';
  const from = $('#pl-from')?.value || null, to = $('#pl-to')?.value || null;
  if (from && to && to < from) { err.textContent = 'يجب أن يكون تاريخ «إلى» بعد «من».'; return; }
  const { data, error } = await sb.rpc('print_log_list', { p_cafe: cafe.id, p_from: from, p_to: to });
  if (error) { $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p></div>`; return; }
  rows = data.rows || [];
  render();
}

const who = (r) => (r.kind === 'shift' ? '' : r.snapshot?.kind === 'table' ? tableText(r.snapshot.table, r.snapshot.table_label) : r.snapshot?.name || (r.snapshot?.kind === 'takeaway' ? 'سفري' : 'كاونتر'));
function render() {
  const s = q.trim().toLowerCase();
  const list = rows.filter((r) => (!kind || r.kind === kind) && (!s || `${r.doc_no} ${who(r)} ${r.by}`.toLowerCase().includes(s)));
  const copies = list.filter((r) => r.copy > 1).length;
  const sum = list.filter((r) => r.kind === 'invoice' && r.copy === 1).reduce((a, r) => a + Number(r.total || 0), 0);
  $('[data-body]').innerHTML = !list.length ? '<div class="state"><h3>لا توجد طبعات</h3><p>جرّب فترة أخرى أو نوعاً آخر.</p></div>'
    : `<div class="kpis">
        <div class="kpi"><small>عدد الأوراق</small><b class="num">${esc(fmtNum(list.length))}</b></div>
        <div class="kpi ${copies ? 'danger' : ''}"><small>نسخ مكررة</small><b class="num">${esc(fmtNum(copies))}</b></div>
        <div class="kpi gold"><small>مجموع الفواتير (أول طبعة)</small><b class="num">${esc(fmtPrice(sum))}</b></div>
      </div>
      <div class="table-wrap"><table class="data"><thead><tr><th>الوقت</th><th>النوع</th><th>الرقم</th><th>المبلغ</th><th>الطابع</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr data-id="${r.id}"><td class="num">${esc(fmtWhen(r.at))}</td>
        <td>${KIND[r.kind]}${r.copy > 1 ? ` <span class="badge badge-warn">نسخة ${esc(fmtNum(r.copy))}</span>` : ''}</td>
        <td class="wrap"><b class="num">#${esc(r.doc_no)}</b>${who(r) ? `<br><small class="muted">${esc(who(r))}</small>` : ''}</td>
        <td class="num">${r.total != null ? esc(fmtPrice(r.total)) : '—'}</td><td>${esc(r.by || '—')}</td>
        <td><div class="row" style="flex-wrap:nowrap"><button class="btn btn-sm" type="button" data-view>👁 عرض</button>
          <button class="btn btn-sm btn-ghost" type="button" data-again>🖨️ نسخة</button></div></td></tr>`).join('')}
      </tbody></table></div>`;
}

function view(r) {
  const m = openModal(`${KIND[r.kind]} #${r.doc_no}`, `<p class="muted" style="margin-bottom:8px">طبعها <b>${esc(r.by || '—')}</b> · ${esc(fmtWhen(r.at))}${r.copy > 1 ? ` · نسخة رقم ${esc(fmtNum(r.copy))}` : ''}</p>
    <div class="rc-preview static" data-preview data-preview-id="log"></div>
    <button class="btn btn-add" type="button" data-again style="width:100%;margin-top:12px">🖨️ اطبع نسخة</button>`);
  previewThermal(tplOf(r), getPaper(), $('[data-preview]', m.body));
  m.body.querySelector('[data-again]').addEventListener('click', () => { again(r); m.close(); });
}
function again(r) {
  reprint(cafe.id, r);
  toast('أُرسلت النسخة إلى الطابعة');
  setTimeout(load, 2500);   // تظهر النسخة في السجل بعد رفعها
}

document.addEventListener('click', (e) => {
  if (!root) return;
  const k = e.target.closest('[data-kind]');
  if (k) { kind = k.dataset.kind; root.querySelectorAll('[data-kind]').forEach((b) => b.classList.toggle('on', b === k)); render(); return; }
  if (e.target.closest('[data-load]')) { load(); return; }
  const tr = e.target.closest('tr[data-id]');
  if (!tr) return;
  const r = rows.find((x) => String(x.id) === tr.dataset.id);
  if (!r) return;
  if (e.target.closest('[data-view]')) view(r);
  else if (e.target.closest('[data-again]')) again(r);
});
document.addEventListener('input', (e) => { if (e.target.id === 'pl-q') { q = e.target.value; render(); } });

registerSW();
start();
