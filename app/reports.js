// =========================================================
// تطبيق PrimeView — أداة «التقارير» (المالك والمدير) بتصميم ديلي دوز
// المبيعات = الطلبات المدفوعة وغير الملغية، حسب يوم الطلب (توقيت دمشق). الأرقام من القاعدة (report).
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, registerSW } from './core.js';
import { bootTool } from './kit/kit.js';
import { METHODS } from './kit/pay-kit.js';

let cafe = null, root = null, range = 'week', from = '', to = '';
const TZ = 'Asia/Damascus';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());   // YYYY-MM-DD
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmtD = (d, opt = { day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'UTC', ...opt }).format(new Date(`${d}T12:00:00Z`));
const short = (n) => (n >= 1e6 ? `${fmtNum(+(n / 1e6).toFixed(1))}M` : n >= 1e3 ? `${fmtNum(Math.round(n / 1e3))}K` : fmtNum(n));
const RANGES = [['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['last-month', 'الشهر الماضي'], ['custom', 'فترة…']];
const KINDS = { table: '🪑 طاولات', takeaway: '🛍️ سفري', counter: '🧾 كاونتر' };

function setRange(k) {
  range = k;
  const t = today();
  if (k === 'today') { from = t; to = t; }
  else if (k === 'yesterday') { from = addDays(t, -1); to = from; }
  else if (k === 'week') { from = addDays(t, -6); to = t; }
  else if (k === 'month') { from = `${t.slice(0, 8)}01`; to = t; }
  else if (k === 'last-month') { to = addDays(`${t.slice(0, 8)}01`, -1); from = `${to.slice(0, 8)}01`; }
}

async function start() {
  const r = await bootTool({ sb, active: 'reports', title: '📊 التقارير', module: 'accounting', label: 'التقارير' });
  if (!r) return;
  ({ cafe, root } = r);
  setRange('week');
  root.innerHTML = `<div class="page-head"><h2>التقارير</h2></div>
    <div class="filters" data-ranges></div>
    <div class="filters hidden" data-custom>
      <label class="muted" for="r-from">من</label><input class="input" type="date" id="r-from">
      <label class="muted" for="r-to">إلى</label><input class="input" type="date" id="r-to">
      <button class="btn btn-sm btn-add" type="button" data-apply>عرض</button></div>
    <div data-body></div>`;
  paintRanges();
  await load();
}

function paintRanges() {
  $('[data-ranges]').innerHTML = RANGES.map(([k, l]) => `<button class="btn btn-sm${range === k ? ' on' : ''}" type="button" data-range="${k}" aria-pressed="${range === k}">${l}</button>`).join('');
  $('[data-custom]').classList.toggle('hidden', range !== 'custom');
}

async function load() {
  $('[data-body]').innerHTML = '<div class="state"><div class="spinner"></div>جارٍ تجهيز التقرير…</div>';
  const { data, error } = await sb.rpc('report', { p_cafe: cafe.id, p_from: from, p_to: to });
  if (error) { $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p></div>`; return; }
  render(data);
}

/** أعمدة يومية (نفس رسوم ديلي دوز) */
function dayChart(days) {
  const max = Math.max(...days.map((d) => d.sales), 1);
  const step = Math.ceil(max / 4);
  const top = step * 4 || 1;
  const many = days.length > 14;
  return `<div class="ch-cols"><div class="ch-axis" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<span style="bottom:${i * 25}%">${esc(short(step * i))}</span>`).join('')}</div>
    <div class="ch-plot">${[1, 2, 3, 4].map((i) => `<i class="ch-grid" style="bottom:${i * 25 * 190 / 212}%"></i>`).join('')}
    ${days.map((d, i) => `<div class="ch-col" tabindex="0" title="${esc(fmtD(d.day, { weekday: 'long', day: 'numeric', month: 'long' }))}: ${esc(fmtPrice(d.sales))} · ${fmtNum(d.orders)} طلب">
      <div class="ch-bar" style="height:${(d.sales / top) * 190}px">${!many && d.sales ? `<b class="num">${esc(short(d.sales))}</b>` : ''}</div>
      <small>${!many || i % Math.ceil(days.length / 10) === 0 ? esc(fmtD(d.day, { day: 'numeric' })) : ''}</small></div>`).join('')}</div></div>`;
}

/** أشرطة أفقية: [{label, value, text}] */
function bars(list, cls = '') {
  const max = Math.max(...list.map((x) => x.value), 1);
  return `<ul class="ch-bars">${list.map((x) => `<li tabindex="0"><span class="ch-label">${esc(x.label)}</span>
    <span class="ch-track"><span class="ch-fill ${cls}" style="width:${Math.max((x.value / max) * 100, x.value ? 2 : 0)}%"></span></span>
    <span class="ch-value num">${esc(x.text)}</span></li>`).join('')}</ul>`;
}

function render(r) {
  const net = r.sales - r.expenses;
  const avg = r.orders ? Math.round(r.sales / r.orders) : 0;
  const title = r.from === r.to ? fmtD(r.from, { weekday: 'long', day: 'numeric', month: 'long' }) : `${fmtD(r.from)} ← ${fmtD(r.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const empty = (t) => `<p class="ch-empty muted">${t}</p>`;
  $('[data-body]').innerHTML = `
    <p class="muted" style="margin-bottom:12px">📅 ${esc(title)}</p>
    ${r.unpaid ? `<p class="note">⚠️ يوجد ${fmtNum(r.unpaid)} طلب بقيمة <span class="num">${esc(fmtPrice(r.unpaid_total))}</span> لم يُسجَّل دفعها، ولم تُحسب في المبيعات.</p>` : ''}
    <div class="kpis">
      <div class="kpi gold"><small>المبيعات</small><b class="num">${esc(fmtPrice(r.sales))}</b></div>
      <div class="kpi"><small>عدد الطلبات</small><b class="num">${fmtNum(r.orders)}</b></div>
      <div class="kpi"><small>متوسط الطلب</small><b class="num">${esc(fmtPrice(avg))}</b></div>
      <div class="kpi danger"><small>المصاريف</small><b class="num">${esc(fmtPrice(r.expenses))}</b></div>
      <div class="kpi ${net >= 0 ? 'ok' : 'danger'}"><small>الصافي (مبيعات − مصاريف)</small><b class="num">${esc(fmtPrice(net))}</b></div>
      <div class="kpi ${r.shifts.diff === 0 ? '' : r.shifts.diff > 0 ? 'warn' : 'danger'}"><small>فرق الدرج (${fmtNum(r.shifts.count)} وردية)</small><b class="num">${r.shifts.diff === 0 ? 'مطابق ✓' : `${r.shifts.diff > 0 ? 'زيادة' : 'نقص'} ${esc(fmtPrice(Math.abs(r.shifts.diff)))}`}</b></div>
    </div>
    ${r.cancelled ? `<p class="muted" style="margin:-6px 0 14px">الطلبات الملغية: ${fmtNum(r.cancelled)}</p>` : ''}
    <div class="ch-grid-2">
      ${r.by_day.length > 1 ? `<section class="card ch-card wide"><h3>المبيعات اليومية</h3>${r.sales ? dayChart(r.by_day) : empty('لا توجد مبيعات في هذه الفترة.')}</section>` : ''}
      <section class="card ch-card"><h3>حسب طريقة الدفع</h3>${r.sales ? bars(Object.entries(METHODS).map(([k, l]) => ({ label: l, value: r.by_method[k], text: fmtPrice(r.by_method[k]) })), 'ok') : empty('لا توجد مبيعات.')}</section>
      <section class="card ch-card"><h3>حسب نوع الطلب</h3>${r.sales ? bars(Object.entries(KINDS).map(([k, l]) => ({ label: l, value: r.by_kind[k], text: fmtPrice(r.by_kind[k]) }))) : empty('لا توجد مبيعات.')}</section>
      <section class="card ch-card"><h3>الأكثر مبيعاً</h3>${r.top_items.length ? bars(r.top_items.map((t) => ({ label: t.name, value: t.qty, text: `${fmtNum(t.qty)} · ${short(t.revenue)}` }))) : empty('لا توجد أصناف مبيعة.')}</section>
      <section class="card ch-card"><h3>المصاريف حسب النوع</h3>${r.expense_cats.length ? bars(r.expense_cats.map((c) => ({ label: c.category, value: c.amount, text: fmtPrice(c.amount) })), 'bad') : empty('لا توجد مصاريف في هذه الفترة.')}</section>
    </div>`;
}

document.addEventListener('click', (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.range) {
    if (b.dataset.range === 'custom') { range = 'custom'; $('#r-from').value = from; $('#r-to').value = to; paintRanges(); return; }
    setRange(b.dataset.range); paintRanges(); load();
  } else if (b.dataset.apply !== undefined) {
    const f = $('#r-from').value, t = $('#r-to').value;
    if (!f || !t || f > t) { toast('اختر تاريخ بداية يسبق تاريخ النهاية.', true); return; }
    from = f; to = t; load();
  }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
