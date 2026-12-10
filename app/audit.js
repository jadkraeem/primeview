// =========================================================
// تطبيق PrimeView — أداة «سجل التتبع» بتصميم ديلي دوز (المالك والمدير)
// مين عمل شو وإيمتى: إلغاء وتعديل الطلبات، التراجع عن الدفع، المصاريف، الورديات، الموظفين، أختام الولاء اليدوية،
// وطلبات الموافقة وقراراتها. بينكتب لحاله من القاعدة، وما حدا بيقدر يعدّله أو يمسحه.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, ROLE, registerSW } from './core.js';
import { bootTool } from './kit/kit.js';

let cafe = null, root = null, rows = [], who = '', what = '', q = '';
const TZ = 'Asia/Damascus';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const fmtWhen = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const DANGER = /إلغاء|حذف|رفض|تراجع|شيل|إزالة/;

async function start() {
  const r = await bootTool({ sb, active: 'audit', title: '🕵️ سجل التتبع', module: null, label: 'سجل التتبع' });
  if (!r) return;
  ({ cafe, root } = r);
  const d = today();
  root.innerHTML = `<div class="page-head"><h2>سجل التتبع</h2></div>
    <p class="muted" style="margin-bottom:12px">يُكتب هذا السجل تلقائياً، ولا يستطيع أحد تعديله أو حذفه.</p>
    <section class="panel">
      <div class="field"><label for="au-from">من</label><input class="input" type="date" id="au-from" value="${d}" max="${d}"></div>
      <div class="field"><label for="au-to">إلى</label><input class="input" type="date" id="au-to" value="${d}" max="${d}"></div>
      <button class="btn btn-add" type="button" data-load>عرض</button>
      <div class="field"><label for="au-who">الشخص</label><select class="input" id="au-who"></select></div>
      <div class="field"><label for="au-what">العملية</label><select class="input" id="au-what"></select></div>
      <div class="field"><label for="au-q">بحث</label><input class="input" id="au-q" type="search" placeholder="رقم طلب، اسم، سبب…"></div>
      <button class="btn" type="button" data-csv>⬇ تنزيل CSV</button>
      <p class="form-error" role="alert"></p>
    </section>
    <div data-body><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>`;
  load();
}

const options = (all, values, sel) => `<option value="">${all}</option>${[...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'))
  .map((v) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('')}`;

async function load() {
  const err = $('.panel .form-error');
  err.textContent = '';
  const from = $('#au-from').value || null, to = $('#au-to').value || null;
  if (from && to && to < from) { err.textContent = 'يجب أن يكون تاريخ «إلى» بعد «من».'; return; }
  const { data, error } = await sb.rpc('audit_list', { p_cafe: cafe.id, p_from: from, p_to: to });
  if (error) { $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p></div>`; return; }
  rows = data.rows;
  if (!rows.some((r) => r.by === who)) who = '';
  if (!rows.some((r) => r.action === what)) what = '';
  $('#au-who').innerHTML = options('كل الأشخاص', rows.map((r) => r.by), who);
  $('#au-what').innerHTML = options('كل العمليات', rows.map((r) => r.action), what);
  render();
}

const filtered = () => {
  const s = q.trim();
  return rows.filter((r) => (!who || r.by === who) && (!what || r.action === what) && (!s || `${r.by} ${r.action} ${r.subject} ${r.details}`.includes(s)));
};

function render() {
  const list = filtered();
  $('[data-body]').innerHTML = !list.length ? '<div class="state"><h3>لا توجد عمليات</h3><p>جرّب فترة أخرى أو ألغِ التصفية.</p></div>'
    : `<p class="muted" style="margin-bottom:8px">${fmtNum(list.length)} عملية</p>
      <div class="table-wrap"><table class="data"><thead><tr><th>الوقت</th><th>الشخص</th><th>العملية</th><th>على</th><th>التفاصيل</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td class="num" style="white-space:nowrap">${esc(fmtWhen(r.at))}</td>
        <td><b>${esc(r.by || 'النظام')}</b>${r.role ? `<br><small class="muted">${esc(ROLE[r.role] || '')}</small>` : ''}</td>
        <td><span class="badge ${DANGER.test(r.action) ? 'badge-danger' : r.action === 'موافقة' ? 'badge-ok' : ''}">${esc(r.action)}</span></td>
        <td class="wrap">${esc(r.subject)}</td><td class="wrap audit-details">${esc(r.details)}</td></tr>`).join('')}
      </tbody></table></div>`;
}

function csv() {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['الوقت', 'الشخص', 'الدور', 'العملية', 'على', 'التفاصيل'],
    ...filtered().map((r) => [fmtWhen(r.at), r.by, ROLE[r.role] || '', r.action, r.subject, r.details])].map((l) => l.map(cell).join(','));
  const url = URL.createObjectURL(new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `سجل-التتبع-${$('#au-from').value}-${$('#au-to').value}.csv` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.addEventListener('click', (e) => {
  if (!root) return;
  if (e.target.closest('[data-load]')) load();
  else if (e.target.closest('[data-csv]')) { if (rows.length) csv(); else toast('لا يوجد ما يُنزَّل.'); }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'au-who') { who = e.target.value; render(); }
  else if (e.target.id === 'au-what') { what = e.target.value; render(); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'au-q') { q = e.target.value; render(); } });

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
