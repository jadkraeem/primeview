// =========================================================
// تطبيق PrimeView — «نظرة عامة»: لوحة المالك والمدير لليوم
// مبيعات اليوم مقارنة بأمس حتى الساعة نفسها، والوردية، وآخر الطلبات، والأكثر مبيعاً، والمواد القليلة.
// الأرقام من القاعدة (dashboard)، وتتحدث وحدها عند كل طلب جديد.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, registerSW } from './core.js';
import { bootTool } from './kit/kit.js';
import { METHODS } from './kit/pay-kit.js';
import { STATUS, orderPlace, fmtTime } from './kit/orders-kit.js';
import { rangeTitle, change, short, colChart, bars } from './kit/report-kit.js';

let cafe = null, root = null, last = null, timer = null, busy = false;
// كمية المادة بوحدتها: 1500 غ ← 1.5 كغ
const UNIT = { g: ['غ', 'كغ'], ml: ['مل', 'لتر'], pc: ['قطعة', null] };
const qtyText = (n, u) => {
  const v = Number(n), [small, big] = UNIT[u] || [u, null];
  return big && Math.abs(v) >= 1000 ? `${fmtNum(+(v / 1000).toFixed(2))} ${big}` : `${fmtNum(+v.toFixed(1))} ${small}`;
};

async function start() {
  const r = await bootTool({ sb, active: 'dashboard', title: '🏠 نظرة عامة', module: 'accounting', label: 'نظرة عامة' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = `<div class="page-head"><h2>نظرة عامة</h2>
      <button class="btn btn-sm" type="button" data-share>📤 مشاركة ملخّص اليوم</button></div>
    <div data-body><div class="state"><div class="spinner"></div>جارٍ تجهيز لمحة اليوم…</div></div>`;
  await load();
  // يتحدث عند كل تغيير في الطلبات (الإشارة نفسها التي تستعملها شاشة الطلبات)، واحتياطياً كل دقيقة
  sb.channel(`orders:${cafe.id}`).on('broadcast', { event: 'changed' }, soon).subscribe();
  setInterval(load, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
}
function soon() { clearTimeout(timer); timer = setTimeout(load, 800); }

async function load() {
  if (busy) return;
  busy = true;
  const { data, error } = await sb.rpc('dashboard', { p_cafe: cafe.id });
  busy = false;
  if (error) {
    if (!last) $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p><button class="btn" type="button" data-retry>إعادة المحاولة</button></div>`;
    return;
  }
  last = data;
  render(data);
}

/** سطر المقارنة تحت الرقم */
const vs = (now, prev, fmt) => {
  const c = change(now, prev);
  return `<span class="kpi-vs ${c?.cls || ''}">${c ? `${esc(c.text)} · ` : ''}أمس حتى الآن: ${esc(fmt(prev))}</span>`;
};

function render(d) {
  const net = d.sales - d.expenses;
  const avg = d.paid_orders ? Math.round(d.sales / d.paid_orders) : 0;
  const s = d.shift;
  const hours = d.by_hour.filter((h, i) => h.orders || h.sales || (i >= 8 && i <= 23));   // ساعات العمل المعتادة + أي ساعة فيها طلبات
  const empty = (t) => `<p class="ch-empty muted">${t}</p>`;
  $('[data-body]').innerHTML = `
    <p class="muted" style="margin-bottom:12px">📅 ${esc(rangeTitle(d.day, d.day))} · يتحدث تلقائياً</p>
    <div class="quick-actions">
      <a class="quick" href="orders.html?new=1"><span>🧾</span>طلب جديد</a>
      <a class="quick" href="orders.html"><span>🔔</span>الطلبات الجارية (${fmtNum(d.live)})</a>
      <a class="quick" href="cash.html"><span>💵</span>${s ? 'الوردية والصندوق' : 'فتح وردية'}</a>
      ${d.approvals ? `<a class="quick" href="approvals.html"><span>✋</span>طلبات موافقة (${fmtNum(d.approvals)})</a>` : ''}
      <a class="quick" href="items.html"><span>🏆</span>تقرير الأصناف</a>
    </div>
    ${d.unpaid ? `<p class="note">⚠️ ${fmtNum(d.unpaid)} طلب اليوم لم يُقبض ثمنه بعد، بقيمة <span class="num">${esc(fmtPrice(d.unpaid_total))}</span>.</p>` : ''}
    <div class="kpis">
      <div class="kpi gold"><small>المبيعات اليوم (المقبوض)</small><b class="num">${esc(fmtPrice(d.sales))}</b>${vs(d.sales, d.yesterday.sales, fmtPrice)}</div>
      <div class="kpi"><small>طلبات اليوم</small><b class="num">${fmtNum(d.orders)}</b>${vs(d.orders, d.yesterday.orders, fmtNum)}</div>
      <div class="kpi"><small>متوسط الطلب</small><b class="num">${esc(fmtPrice(avg))}</b></div>
      ${Object.entries(METHODS).map(([k, l]) => `<div class="kpi"><small>${l}</small><b class="num">${esc(fmtPrice(d.by_method[k]))}</b></div>`).join('')}
      <div class="kpi danger"><small>مصاريف اليوم</small><b class="num">${esc(fmtPrice(d.expenses))}</b></div>
      <div class="kpi ${net >= 0 ? 'ok' : 'danger'}"><small>صافي اليوم (مبيعات − مصاريف)</small><b class="num">${esc(fmtPrice(net))}</b></div>
      <div class="kpi ${s ? 'ok' : 'warn'}"><small>الوردية</small><b style="font-size:16px">${s
        ? `مفتوحة منذ <span class="num">${esc(fmtTime(s.opened_at))}</span> · ${esc(s.opened_by || '')}<br><span class="muted" style="font-size:13px">المتوقع في الدرج: <span class="num">${esc(fmtPrice(s.expected_cash))}</span></span>`
        : 'لا توجد وردية مفتوحة'}</b></div>
    </div>
    ${d.cancelled ? `<p class="muted" style="margin:-6px 0 14px">الطلبات الملغاة اليوم: ${fmtNum(d.cancelled)}</p>` : ''}
    <div class="ch-grid-2">
      <section class="card ch-card wide"><h3>المبيعات حسب الساعة</h3>${d.sales ? colChart(hours.map((h) => ({ value: h.sales,
        title: `الساعة ${h.h}:00: ${fmtPrice(h.sales)} · ${fmtNum(h.orders)} طلب`, top: h.sales ? short(h.sales) : '', label: String(h.h) }))) : empty('لا توجد مبيعات مقبوضة اليوم بعد.')}</section>
      <section class="card ch-card"><h3>آخر الطلبات</h3>${d.latest.length ? `<ul class="mini-list">${d.latest.map((o) => `<li>
          <span><b class="num">#${fmtNum(o.no)}</b> · ${esc(orderPlace(o))} · <span class="muted num">${esc(fmtTime(o.created_at))}</span></span>
          <span class="row" style="gap:6px;flex-wrap:nowrap"><span class="badge ${STATUS[o.status]?.badge || ''}">${esc(STATUS[o.status]?.label || o.status)}</span>
            ${o.status !== 'cancelled' ? (o.paid ? '<span class="badge badge-ok">مدفوع</span>' : '<span class="badge badge-warn">غير مدفوع</span>') : ''}
            <b class="num">${esc(fmtPrice(o.total))}</b></span></li>`).join('')}</ul>` : empty('لا توجد طلبات اليوم بعد.')}</section>
      <section class="card ch-card"><h3>الأكثر مبيعاً اليوم</h3>${d.top_items.length ? bars(d.top_items.map((t) => ({ label: t.name, value: t.qty, text: `${fmtNum(t.qty)} · ${short(t.revenue)}` })))
        : empty('لا توجد أصناف مبيعة اليوم بعد.')}</section>
      ${d.low_stock.length ? `<section class="card ch-card"><h3>⚠️ مواد قاربت على النفاد</h3><ul class="mini-list">${d.low_stock.map((m) => `<li><span>${esc(m.name)}</span>
          <span class="badge ${Number(m.stock) <= 0 ? 'badge-danger' : 'badge-warn'}">${esc(qtyText(m.stock, m.unit))} <small>(الحدّ ${esc(qtyText(m.min_stock, m.unit))})</small></span></li>`).join('')}</ul>
          <a class="btn btn-sm btn-ghost" href="inventory.html" style="margin-top:10px">فتح المخزون</a></section>` : ''}
    </div>`;
}

/** ملخّص اليوم نصاً: يُفتح في واتساب (يختار المالك المحادثة) أو يُنسخ */
function summaryText(d) {
  const lines = [
    `📊 ملخّص ${cafe.name} — ${rangeTitle(d.day, d.day)}`, '',
    `💰 المبيعات المقبوضة: ${fmtPrice(d.sales)} (${Object.entries(METHODS).map(([k, l]) => `${l.replace(/^\S+\s/, '')} ${fmtPrice(d.by_method[k])}`).join(' · ')})`,
    `🧾 الطلبات: ${fmtNum(d.orders)}${d.cancelled ? ` · الملغاة: ${fmtNum(d.cancelled)}` : ''}`,
    `💸 المصاريف: ${fmtPrice(d.expenses)}`,
    `✅ الصافي: ${fmtPrice(d.sales - d.expenses)}`,
    d.unpaid ? `⏳ لم يُقبض بعد: ${fmtPrice(d.unpaid_total)} (${fmtNum(d.unpaid)} طلب)` : null,
    d.top_items.length ? `🏆 الأكثر مبيعاً: ${d.top_items.slice(0, 3).map((t) => `${t.name} (${fmtNum(t.qty)})`).join('، ')}` : null,
    d.low_stock.length ? `⚠️ مواد قاربت على النفاد: ${d.low_stock.map((m) => m.name).join('، ')}` : null,
  ];
  return lines.filter((x) => x !== null).join('\n');
}

document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  if (e.target.closest('[data-retry]')) { $('[data-body]').innerHTML = '<div class="state"><div class="spinner"></div></div>'; load(); return; }
  if (e.target.closest('[data-share]') && last) {
    const text = summaryText(last);
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (er) { if (er?.name === 'AbortError') return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
