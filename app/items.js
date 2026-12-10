// =========================================================
// تطبيق PrimeView — «تقرير الأصناف» (المالك والمدير)
// كل صنف في المنيو: كم بيع، وكم أدخل، ونسبته من الإيراد، والتغيّر عن الفترة السابقة بالطول نفسه،
// والأصناف التي لم تُبع أبداً. المبيعات = الطلبات المدفوعة وغير الملغية (مثل «التقارير»). الأرقام من report_items.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, registerSW } from './core.js';
import { bootTool } from './kit/kit.js';
import { fmtTime } from './kit/orders-kit.js';
import { RANGES, rangeDates, rangeTitle, fmtD, change, downloadCSV } from './kit/report-kit.js';

let cafe = null, root = null, range = 'month', from = '', to = '';
let data = null, cat = '', sort = 'qty', q = '', onlyUnsold = false;
const SORTS = [['qty', 'الأكثر كمية'], ['revenue', 'الأعلى إيراداً'], ['least', 'الأقل مبيعاً'], ['change', 'الأكبر تغيّراً'], ['menu', 'ترتيب المنيو']];

async function start() {
  const r = await bootTool({ sb, active: 'items', title: '🏆 تقرير الأصناف', module: 'accounting', label: 'تقرير الأصناف' });
  if (!r) return;
  ({ cafe, root } = r);
  ({ from, to } = rangeDates(range));
  root.innerHTML = `<div class="page-head"><h2>تقرير الأصناف</h2>
      <button class="btn btn-sm" type="button" data-csv>⬇ تنزيل Excel (CSV)</button></div>
    <div class="filters" data-ranges></div>
    <div class="filters hidden" data-custom>
      <label class="muted" for="it-from">من</label><input class="input" type="date" id="it-from">
      <label class="muted" for="it-to">إلى</label><input class="input" type="date" id="it-to">
      <button class="btn btn-sm btn-add" type="button" data-apply>عرض</button></div>
    <div data-body><div class="state"><div class="spinner"></div>جارٍ تجهيز التقرير…</div></div>`;
  paintRanges();
  await load();
}

function paintRanges() {
  $('[data-ranges]').innerHTML = RANGES.map(([k, l]) => `<button class="btn btn-sm${range === k ? ' on' : ''}" type="button" data-range="${k}" aria-pressed="${range === k}">${l}</button>`).join('');
  $('[data-custom]').classList.toggle('hidden', range !== 'custom');
}

async function load() {
  $('[data-body]').innerHTML = '<div class="state"><div class="spinner"></div>جارٍ تجهيز التقرير…</div>';
  const { data: d, error } = await sb.rpc('report_items', { p_cafe: cafe.id, p_from: from, p_to: to });
  if (error) { $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p></div>`; return; }
  data = d;
  if (cat && !d.items.some((i) => i.category === cat)) cat = '';
  render();
}

const share = (i) => (data.total_revenue ? (i.revenue / data.total_revenue) * 100 : 0);
function list() {
  const s = q.trim();
  const rows = data.items.filter((i) => (!cat || i.category === cat) && (!onlyUnsold || !i.qty) && (!s || i.name.includes(s)));
  const by = {
    qty: (a, b) => b.qty - a.qty || b.revenue - a.revenue,
    revenue: (a, b) => b.revenue - a.revenue || b.qty - a.qty,
    least: (a, b) => a.qty - b.qty || a.revenue - b.revenue,
    change: (a, b) => Math.abs(b.qty - b.qty_prev) - Math.abs(a.qty - a.qty_prev),
    menu: null,
  }[sort];
  return by ? rows.slice().sort(by) : rows;
}

const lastSold = (t) => {
  if (!t) return '—';
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus' }).format(new Date(t));
  return `${fmtD(d)} ${fmtTime(t)}`;
};

function render() {
  const items = data.items;
  const menuItems = items.filter((i) => !i.manual && !i.removed);
  const sold = menuItems.filter((i) => i.qty > 0).length, unsold = menuItems.length - sold;
  const discount = items.reduce((a, i) => a + Number(i.discount), 0);
  const ch = change(data.total_revenue, data.total_revenue_prev);
  const prev = rangeTitle(data.prev_from, data.prev_to);
  const cats = [...new Set(items.map((i) => i.category))];
  const rows = list();
  const top = [...menuItems].sort((a, b) => b.qty - a.qty)[0];
  $('[data-body]').innerHTML = `
    <p class="muted" style="margin-bottom:12px">📅 ${esc(rangeTitle(data.from, data.to))} · المقارنة مع: ${esc(prev)}</p>
    <div class="kpis">
      <div class="kpi gold"><small>إيراد الأصناف</small><b class="num">${esc(fmtPrice(data.total_revenue))}</b>
        <span class="kpi-vs ${ch?.cls || ''}">${ch ? `${esc(ch.text)} · ` : ''}قبلها: ${esc(fmtPrice(data.total_revenue_prev))}</span></div>
      <div class="kpi"><small>القطع المبيعة</small><b class="num">${fmtNum(data.total_qty)}</b></div>
      <div class="kpi ok"><small>أصناف بيعت</small><b class="num">${fmtNum(sold)}</b>${top?.qty ? `<span class="kpi-vs">الأول: ${esc(top.name)}</span>` : ''}</div>
      <div class="kpi ${unsold ? 'warn' : ''}"><small>أصناف لم تُبع أبداً</small><b class="num">${fmtNum(unsold)}</b>${unsold ? '<button class="kpi-link" type="button" data-unsold>اعرضها</button>' : ''}</div>
      ${discount ? `<div class="kpi danger"><small>خصومات الأسعار الخاصة</small><b class="num">${esc(fmtPrice(discount))}</b></div>` : ''}
    </div>
    <div class="filters">
      <select class="input" data-cat aria-label="القسم" style="width:auto"><option value="">كل الأقسام</option>${cats.map((c) => `<option${c === cat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select class="input" data-sort aria-label="الترتيب" style="width:auto">${SORTS.map(([k, l]) => `<option value="${k}"${k === sort ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <input class="input" type="search" data-q placeholder="🔍 ابحث عن صنف…" value="${esc(q)}" aria-label="ابحث عن صنف" style="width:auto;flex:1;min-width:140px">
      <label class="check"><input type="checkbox" data-only-unsold${onlyUnsold ? ' checked' : ''}> غير المبيعة فقط</label>
    </div>
    <div data-table>${table(rows)}</div>`;
}

function table(rows) {
  if (!rows.length) return '<div class="state"><h3>لا توجد أصناف</h3><p>جرّب فترة أو قسماً آخر، أو ألغِ التصفية.</p></div>';
  return `<div class="table-wrap"><table class="data items-table"><thead><tr>
      <th>الصنف</th><th>الكمية</th><th>الإيراد</th><th>النسبة من الإيراد</th><th>عن الفترة السابقة</th><th>طلبات</th><th>آخر بيع</th></tr></thead><tbody>
    ${rows.map((i) => {
      const c = change(i.qty, i.qty_prev);
      const pct = share(i);
      return `<tr class="${i.qty ? '' : 'unsold'}">
        <td class="wrap item-name"><b>${esc(i.name)}</b><br><small class="muted">${esc(i.category)}${i.price != null ? ` · ${esc(fmtPrice(i.price))}` : ''}${i.available === false ? ' · غير متوفر' : ''}</small></td>
        <td class="num" data-l="الكمية"><b>${fmtNum(i.qty)}</b></td>
        <td class="num" data-l="الإيراد">${esc(fmtPrice(i.revenue))}${Number(i.discount) ? `<br><small class="muted">خصم ${esc(fmtPrice(i.discount))}</small>` : ''}</td>
        <td data-l="النسبة"><span class="share"><span class="ch-track"><span class="ch-fill" style="width:${Math.max(pct, i.revenue ? 1.5 : 0)}%"></span></span><span class="num">${fmtNum(+pct.toFixed(1))}٪</span></span></td>
        <td class="num" data-l="عن السابقة">${c ? `<span class="kpi-vs ${c.cls}">${esc(c.text)}</span>` : '<span class="muted">—</span>'}<br><small class="muted">قبلها: ${fmtNum(i.qty_prev)}</small></td>
        <td class="num" data-l="طلبات">${fmtNum(i.orders)}</td>
        <td class="num" data-l="آخر بيع" style="white-space:nowrap">${esc(lastSold(i.last_sold))}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

function csv() {
  const rows = list();
  if (!rows.length) { toast('لا يوجد ما يُنزَّل.'); return; }
  downloadCSV(`تقرير-الأصناف-${data.from}-${data.to}`, [
    ['الصنف', 'القسم', 'سعر المنيو', 'الكمية', 'الإيراد', 'النسبة من الإيراد ٪', 'خصومات', 'عدد الطلبات', 'كمية الفترة السابقة', 'إيراد الفترة السابقة', 'آخر بيع'],
    ...rows.map((i) => [i.name, i.category, i.price ?? '', i.qty, i.revenue, share(i).toFixed(1), i.discount, i.orders, i.qty_prev, i.revenue_prev, i.last_sold ? lastSold(i.last_sold) : '']),
  ]);
}

const repaint = () => { $('[data-table]').innerHTML = table(list()); };
document.addEventListener('click', (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.range) {
    if (b.dataset.range === 'custom') { range = 'custom'; $('#it-from').value = from; $('#it-to').value = to; paintRanges(); return; }
    range = b.dataset.range; ({ from, to } = rangeDates(range)); paintRanges(); load();
  } else if (b.dataset.apply !== undefined) {
    const f = $('#it-from').value, t = $('#it-to').value;
    if (!f || !t || f > t) { toast('اختر تاريخ بداية يسبق تاريخ النهاية.', true); return; }
    from = f; to = t; load();
  } else if (b.dataset.csv !== undefined) { if (data) csv(); }
  else if (b.dataset.unsold !== undefined) { onlyUnsold = true; sort = 'menu'; render(); }
});
document.addEventListener('change', (e) => {
  if (!root || !root.contains(e.target) || !data) return;
  if (e.target.matches('[data-cat]')) { cat = e.target.value; repaint(); }
  else if (e.target.matches('[data-sort]')) { sort = e.target.value; repaint(); }
  else if (e.target.matches('[data-only-unsold]')) { onlyUnsold = e.target.checked; repaint(); }
});
document.addEventListener('input', (e) => {
  if (root?.contains(e.target) && e.target.matches('[data-q]') && data) { q = e.target.value; repaint(); }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
