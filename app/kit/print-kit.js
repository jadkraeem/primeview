// =========================================================
// الطباعة الحرارية (80 أو 58 ملم) بلا هوامش: ورقة المطبخ، فاتورة الزبون، تقرير الوردية.
// - قياس الورق لكل جهاز (لأن الطابعة موصولة فيه)، وشكل الفاتورة للمقهى كله (من الإعدادات).
// - الورقة بتنطبع من إطار مخفي معزول عن تنسيقات الصفحة، وطولها بينقاس بالضبط.
// - كل ورقة بتنسجّل بسجل الطباعة: بتنحفظ على الجهاز أول، وبترتفع لحالها (ولو النت مقطوع بترتفع بعدين).
// - بلا إيموجي بالورق (الإطار ما بيمرّ على محوّل الأيقونات): الأيقونات رسومات خطية.
// =========================================================
import { sb, esc, fmtNum, fmtPrice, toast, errText } from '../core.js';
import { ic } from '../../js/icons.js';
import { tableText } from './tables-kit.js';

const TZ = 'Asia/Damascus';
const fmtDT = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: TZ, day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const fmtT = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};

// ---------- قياس الورق (لكل جهاز) ----------
const PAPER_KEY = 'pv-paper';
export const PAPER_DEFAULT = { width: 80, kitchen: { font: 120, min: 81, extra: 2 }, invoice: { font: 100, min: 81, extra: 4 } };
export const LIMITS = { font: [70, 150], min: [59, 300], extra: [0, 40] };
const clamp = (v, [lo, hi], d) => (v !== '' && v !== null && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
export function cleanPaper(p) {
  const kind = (k) => Object.fromEntries(Object.entries(LIMITS).map(([f, r]) => [f, clamp(p?.[k]?.[f], r, PAPER_DEFAULT[k][f])]));
  return { width: Number(p?.width) === 58 ? 58 : 80, kitchen: kind('kitchen'), invoice: kind('invoice') };
}
export const getPaper = () => cleanPaper(store.get(PAPER_KEY, null));
export const setPaper = (p) => store.set(PAPER_KEY, cleanPaper(p));

// ---------- الطباعة التلقائية لورقة المطبخ (لكل جهاز، مطفية بالأصل) ----------
const AUTO_KEY = 'pv-autoprint';
export const autoPrintOn = () => store.get(AUTO_KEY, false) === true;
export const setAutoPrint = (on) => store.set(AUTO_KEY, !!on);
/** زر بالشريط العلوي لتشغيل/إطفاء الطباعة التلقائية على هالجهاز */
export function autoPrintButton(btn) {
  const paint = () => {
    const on = autoPrintOn();
    btn.textContent = on ? '🖨️ الطباعة التلقائية: مفعّلة' : '🖨️ الطباعة التلقائية: متوقفة';
    btn.classList.toggle('btn-gold', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = 'تُطبع ورقة المطبخ تلقائياً لكل طلب جديد (على هذا الجهاز فقط)';
  };
  btn.addEventListener('click', () => {
    setAutoPrint(!autoPrintOn());
    paint();
    toast(autoPrintOn() ? 'ستُطبع ورقة مطبخ تلقائياً لكل طلب جديد على هذا الجهاز ✓' : 'أُوقفت الطباعة التلقائية على هذا الجهاز');
  });
  paint();
}

// ---------- شكل الفاتورة (للمقهى كله) ----------
export const RECEIPT_STYLES = { classic: 'الكلاسيكي', lines: 'خطوط عريضة', boxed: 'إطارات', simple: 'بسيط' };
export const RECEIPT_DEFAULT = {
  style: 'classic', title: '', titleSize: 'normal', header: '', address: '', phone: '',
  footer: 'شكراً لزيارتكم', footer2: '', cup: true, price: true, count: true, totalDark: false,
};
export const RECEIPT_MAX = { title: 40, header: 120, address: 120, phone: 40, footer: 200, footer2: 200 };
export function receiptDesign(raw) {
  const d = { ...RECEIPT_DEFAULT };
  Object.keys(d).forEach((k) => { if (typeof raw?.[k] === typeof d[k]) d[k] = raw[k]; });
  Object.entries(RECEIPT_MAX).forEach(([k, n]) => { d[k] = String(d[k]).slice(0, n); });
  if (!RECEIPT_STYLES[d.style]) d.style = 'classic';
  if (d.titleSize !== 'big') d.titleSize = 'normal';
  return d;
}

// إعدادات الطباعة من القاعدة (اسم المقهى + شكل الفاتورة)، بتنقرا مرة وحدة بالصفحة
let settings = null;
export async function loadPrintSettings(cafeId, force = false) {
  if (settings && !force && settings.cafeId === cafeId) return settings;
  const { data, error } = await sb.rpc('print_settings', { p_cafe: cafeId });
  if (error) throw error;
  settings = { cafeId, cafe: data.cafe, role: data.role, receipt: receiptDesign(data.receipt) };
  return settings;
}
export const printSettings = () => settings;

// ---------- القوالب ----------
const PAY = { cash: 'نقداً', card: 'بطاقة', transfer: 'تحويل' };
const lines = (t, cls) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => `<div class="${cls}">${esc(x)}</div>`).join('');
/** مكان الطلب بلا إيموجي */
export function placeText(o) {
  if (o.kind === 'table') return tableText(o.table, o.table_label);
  if (o.kind === 'takeaway') return `سفري${o.name ? ` · ${o.name}` : ''}`;
  return `كاونتر${o.name ? ` · ${o.name}` : ''}`;
}
/** نفس الصنف بنفس السعر بسطر واحد، والملاحظات المختلفة تحته */
export function groupLines(list) {
  const map = new Map();
  (list || []).forEach((l) => {
    const key = `${l.name}|${l.price}`;
    const g = map.get(key);
    if (!g) { map.set(key, { ...l, qty: Number(l.qty), notes: l.note ? [l.note] : [] }); return; }
    g.qty += Number(l.qty);
    if (l.note && !g.notes.includes(l.note)) g.notes.push(l.note);
  });
  return [...map.values()].map((g) => ({ ...g, note: g.notes.join(' · ') }));
}

/** فاتورة الزبون. o = الطلب (+ got/change إذا الدفع كاش مع حساب الباقي) */
export function receiptTpl(o, s = settings, design = s?.receipt) {
  const d = receiptDesign(design);
  const g = groupLines(o.lines);
  const count = (o.lines || []).reduce((a, l) => a + Number(l.qty), 0);
  return `<div class="receipt st-${d.style}${d.totalDark ? ' total-dark' : ''}">
    <h1 class="${d.titleSize === 'big' ? 'huge' : ''}">${d.cup ? `<span class="cup">${ic('coffee')}</span> ` : ''}${esc(d.title || s?.cafe || '')}</h1>
    ${d.address ? `<div class="center small">${esc(d.address)}</div>` : ''}
    ${d.phone ? `<div class="center small" dir="ltr">${esc(d.phone)}</div>` : ''}
    ${lines(d.header, 'center head-note')}
    <div class="big place">${esc(placeText(o))}</div>
    <div class="center small">فاتورة #${esc(o.no)} · ${esc(fmtDT(o.created_at || Date.now()))}</div>
    ${o.phone ? `<div class="center small" dir="ltr">${esc(o.phone)}</div>` : ''}
    <hr>
    <table class="items">
      <thead><tr><th>الصنف</th>${d.price ? '<th>السعر</th>' : ''}<th>العدد</th><th>الإجمالي</th></tr></thead>
      <tbody>${g.map((l) => `<tr><td>${esc(l.name)}${l.note ? `<div class="note">ملاحظة: ${esc(l.note)}</div>` : ''}</td>
        ${d.price ? `<td class="n">${esc(fmtNum(l.price))}</td>` : ''}<td class="n">${esc(fmtNum(l.qty))}</td><td class="n">${esc(fmtNum(l.price * l.qty))}</td></tr>`).join('')}</tbody>
    </table>
    <hr>
    ${d.count ? `<div class="line"><span>عدد القطع</span><span>${esc(fmtNum(count))}</span></div>` : ''}
    <div class="line total"><span>إجمالي الفاتورة</span><span>${esc(fmtPrice(o.total))}</span></div>
    ${o.paid && o.pay_method ? `<div class="line"><span>الدفع</span><span>${esc(PAY[o.pay_method] || o.pay_method)}</span></div>
      ${o.pay_method === 'cash' && o.got != null ? `<div class="line"><span>المستلم</span><span>${esc(fmtPrice(o.got))}</span></div>
        <div class="line"><span>الباقي</span><span>${esc(fmtPrice(o.change ?? 0))}</span></div>` : ''}`
    : '<div class="line"><span>الحالة</span><span>غير مدفوع</span></div>'}
    ${o.copy ? '<div class="center small copy">نسخة</div>' : ''}
    ${d.footer.trim() || d.footer2.trim() ? `<div class="end">${lines(d.footer, 'thanks')}${lines(d.footer2, 'small')}</div>` : ''}
  </div>`;
}

/** ورقة المطبخ: المكان والأصناف والملاحظات، بلا أسعار */
export function kitchenTpl(o) {
  return `<div class="ticket">
    <div class="big">${esc(placeText(o))}</div>
    <div class="center small">ورقة المطبخ · طلب #${esc(o.no)} · ${esc(fmtT(o.created_at || Date.now()))}${o.copy ? ' · نسخة' : ''}</div>
    <hr>
    ${(o.lines || []).map((l) => `<div class="item">${esc(fmtNum(l.qty))}× ${esc(l.name)}${l.note ? `<div class="note">ملاحظة: ${esc(l.note)}</div>` : ''}</div>`).join('')}
    ${o.note ? `<hr><div class="note">ملاحظة الطلب: ${esc(o.note)}</div>` : ''}
  </div>`;
}

/** تقرير الوردية (بعد الإغلاق أو من السجل) */
export function shiftTpl(sh, s = settings) {
  const row = (l, v) => `<div class="line"><span>${l}</span><span>${v}</span></div>`;
  const p = (n) => esc(fmtPrice(n ?? 0));
  return `<div class="receipt">
    <h1>${esc(s?.cafe || '')}</h1>
    <div class="big">تقرير وردية</div>
    ${row('الفتح', `${esc(fmtDT(sh.opened_at))}`)}
    ${row('فتحها', esc(sh.opened_by || '—'))}
    ${row('الإغلاق', sh.closed_at ? esc(fmtDT(sh.closed_at)) : '—')}
    ${row('أغلقها', esc(sh.closed_by || '—'))}
    <hr>
    ${row('رصيد البداية', p(sh.opening_cash))}
    ${row('مبيعات نقدية', p(sh.cash))}
    ${row('بطاقة', p(sh.card))}
    ${row('تحويل', p(sh.transfer))}
    ${row('مجموع المبيعات', p(sh.sales))}
    ${row('عدد الطلبات', esc(fmtNum(sh.orders ?? 0)))}
    ${row('مصاريف من الدرج', p(sh.drawer_expenses))}
    <hr>
    ${row('المتوقع في الدرج', p(sh.expected_cash))}
    ${row('المعدود', sh.counted_cash != null ? p(sh.counted_cash) : '—')}
    <div class="line total"><span>الفرق</span><span>${sh.diff != null ? `${sh.diff > 0 ? '+' : sh.diff < 0 ? '−' : ''}${p(Math.abs(sh.diff))}` : '—'}</span></div>
    ${sh.note ? `<p class="small">ملاحظة: ${esc(sh.note)}</p>` : ''}
    ${sh.copy ? '<div class="center small copy">نسخة</div>' : ''}
  </div>`;
}

// ---------- بناء الورقة والطباعة ----------
const css = (body, k) => {
  const px = (n) => `${Math.round(n * k * 10) / 1000}px`;   // k نسبة مئوية
  return `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: #fff; color: #000; }
  body { width: ${body}mm; margin: 0 auto; padding: 1mm 0; display: flow-root; font-family: Tahoma, Arial, sans-serif; font-size: ${px(14)}; line-height: 1.5; overflow-wrap: anywhere; }
  svg { width: 1em; height: 1em; vertical-align: -.15em; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  h1 { font-size: ${px(24)}; text-align: center; }
  .center { text-align: center; }
  .small { font-size: ${px(12)}; }
  .big { text-align: center; font-size: ${px(22)}; font-weight: bold; }
  .copy { font-weight: bold; margin-top: 1mm; }
  hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
  .line { display: flex; justify-content: space-between; gap: 3mm; padding: .6mm 0; }
  .line span:last-child { white-space: nowrap; }
  .note { font-size: ${px(13)}; padding-inline-start: 4mm; }
  .total { font-size: ${px(19)}; font-weight: bold; }
  .items { width: 100%; border-collapse: collapse; }
  .items th { font-size: ${px(12)}; font-weight: bold; border-bottom: 1px solid #000; padding: .4mm .8mm; text-align: center; }
  .items th:first-child, .items td:first-child { text-align: start; padding-inline-start: 0; }
  .items td { padding: .8mm .8mm; vertical-align: top; border-bottom: 1px dotted #000; }
  .items td.n { text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .items td.n:last-child { font-weight: bold; padding-inline-end: 0; }
  .items tr:last-child td { border-bottom: 0; }
  .items .note { padding-inline-start: 0; }
  .ticket { line-height: 1.35; }
  .ticket hr { margin: 1mm 0; }
  .ticket .item { font-size: ${px(17)}; font-weight: bold; padding: .4mm 0; }
  .ticket .note { font-size: ${px(14)}; }
  .end { text-align: center; margin-top: 3mm; padding-top: 2mm; border-top: 1px dashed #000; }
  .receipt h1.huge { font-size: ${px(31)}; line-height: 1.3; }
  .head-note { font-size: ${px(13)}; font-weight: bold; margin-top: 1mm; }
  .thanks { font-weight: bold; }
  .st-lines hr { border-top: 2px solid #000; }
  .st-lines .items th { border-bottom: 2px solid #000; }
  .st-lines .items td { border-bottom: 1px solid #000; }
  .st-lines .items tr:last-child td { border-bottom: 0; }
  .st-lines .end { border-top: 2px solid #000; }
  .st-boxed .place { border: 2px solid #000; border-radius: 2mm; padding: .8mm; margin: 1.5mm 0 1mm; }
  .st-boxed .total { border: 2px solid #000; border-radius: 2mm; padding: 1.2mm 1.5mm; margin: 1mm 0; }
  .st-boxed .end { border: 1px solid #000; border-radius: 2mm; padding: 1.5mm; }
  .st-simple hr { border-top: 0; margin: 1.5mm 0; }
  .st-simple .items th { border-bottom: 1px solid #000; }
  .st-simple .items td { border-bottom: 0; }
  .st-simple .end { border-top: 0; }
  .total-dark .total { background: #000; color: #fff; padding: 1.2mm 1.5mm; border-radius: 1.5mm; margin: 1mm 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;
};

/** بيبني الورقة بإطار مخفي (أو ظاهر داخل host للمعاينة) وبيرجّع طولها بالملم */
function build(tpl, paper, id, host = null) {
  document.getElementById(id)?.remove();
  const frame = document.createElement('iframe');
  frame.id = id;
  frame.tabIndex = -1;
  if (host) {
    frame.title = 'معاينة الورقة';
    frame.className = 'receipt-frame';
    frame.style.width = `${paper.width}mm`;
    host.replaceChildren(frame);
  } else {
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = `position:fixed;inset-inline-start:-10000px;top:0;width:${paper.width}mm;height:10px;border:0;visibility:hidden`;
    document.body.appendChild(frame);
  }
  const doc = frame.contentDocument;
  doc.open();
  doc.write('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>طباعة</title></head><body></body></html>');
  doc.close();
  doc.body.innerHTML = tpl;   // القوالب كلها مبنية بـ esc
  const set = paper[doc.body.querySelector('.ticket') ? 'kitchen' : 'invoice'];
  const style = doc.createElement('style');
  style.textContent = css(paper.width === 58 ? 48 : 72, set.font);
  doc.head.appendChild(style);
  // المتصفح بيتجاهل «80mm auto»، فمنقيس طول الورقة ومنحدد قياس الصفحة بالضبط.
  // الورقة لازم تضل أطول من عرضها، وإلا الطابعة بتقلبها بالعرض وبتصغّر الكتابة.
  const height = Math.max(set.min, paper.width + 1, Math.ceil(doc.body.getBoundingClientRect().height * 25.4 / 96) + set.extra);
  const page = doc.createElement('style');
  page.textContent = `@page { size: ${paper.width}mm ${height}mm; margin: 0; }`;
  doc.head.appendChild(page);
  return { frame, height };
}

export function previewThermal(tpl, paper, host) {
  const { frame } = build(tpl, paper, `pv-preview-${host.dataset.previewId || 'x'}`, host);
  frame.style.height = `${Math.ceil(frame.contentDocument.body.getBoundingClientRect().height) + 12}px`;
}
export function measureThermal(tpl, paper) {
  const { frame, height } = build(tpl, paper, 'pv-measure');
  frame.remove();
  return height;
}

const queue = [];
let printing = false;
/** كل ورقة بتنطر اللي قبلها، حتى ما تضيع ورقة المطبخ لما تجي معها فاتورة */
export function printThermal(tpl) {
  queue.push(tpl);
  if (!printing) next();
}
function next() {
  const tpl = queue.shift();
  if (!tpl) { printing = false; return; }
  printing = true;
  const { frame } = build(tpl, getPaper(), 'pv-print-frame');
  setTimeout(() => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); }   // نافذة الطباعة توقف التنفيذ حتى تُغلق
    finally { setTimeout(next, 700); }
  }, 150);
}

// ---------- سجل الطباعة (قائمة انتظار على الجهاز) ----------
const LOG_KEY = 'pv-print-log';
let me = null, sending = false, started = false;
const readQ = () => { const q = store.get(LOG_KEY, []); return Array.isArray(q) ? q : []; };
const writeQ = (q) => store.set(LOG_KEY, q.slice(-300));

const slimOrder = (o) => ({
  no: o.no, kind: o.kind, table: o.table, name: o.name, phone: o.phone || '', note: o.note || '', created_at: o.created_at,
  total: o.total, paid: !!o.paid, pay_method: o.pay_method || null, got: o.got ?? null, change: o.change ?? null,
  lines: (o.lines || []).map((l) => ({ name: l.name, price: l.price, qty: l.qty, note: l.note || '' })),
});
const SHIFT_KEYS = ['id', 'opened_at', 'opened_by', 'closed_at', 'closed_by', 'opening_cash', 'cash', 'card', 'transfer', 'sales', 'orders', 'drawer_expenses', 'expected_cash', 'counted_cash', 'diff', 'note'];

/** kind: invoice | kitchen | shift */
function logPrint(cafeId, kind, doc) {
  try {
    const shift = kind === 'shift';
    const snap = shift ? Object.fromEntries(SHIFT_KEYS.map((k) => [k, doc[k] ?? null])) : slimOrder(doc);
    writeQ([...readQ(), {
      ref: crypto.randomUUID(), by: me, cafe: cafeId, kind,
      order: shift || typeof doc.id !== 'number' ? null : doc.id,
      doc_no: String(shift ? `وردية ${doc.id}` : doc.no ?? '').slice(0, 40),
      total: shift ? (doc.sales ?? null) : (doc.total ?? null), snap, at: new Date().toISOString(),
    }]);
  } catch { return; }
  flush();
}

async function flush() {
  if (sending || !me) return;
  sending = true;
  try {
    // كل حساب بيرفع طبعاته هو، حتى ما تنكتب باسم غيره
    for (const e of readQ().filter((x) => x.by === me)) {
      const { error } = await sb.rpc('log_print', {
        p_cafe: e.cafe, p_ref: e.ref, p_kind: e.kind, p_order: e.order, p_doc_no: e.doc_no,
        p_total: e.total, p_snapshot: e.snap, p_at: e.at,
      });
      if (!error) { writeQ(readQ().filter((x) => x.ref !== e.ref)); continue; }
      // بلا نت أو الجلسة خلصت: بتضل ناطرة للمرة الجاية
      if (!navigator.onLine || /fetch|network|JWT|Gateway|Unavailable/i.test(error.message || '') || ['PGRST301', 'PGRST303'].includes(error.code)) break;
      const tries = (e.tries || 0) + 1;   // خطأ في البيانات نفسها: نحاول بضع مرات ثم نتركها
      writeQ(readQ().flatMap((x) => (x.ref !== e.ref ? [x] : tries < 10 ? [{ ...x, tries }] : [])));
    }
  } catch { /* تُعاد لاحقاً */ } finally { sending = false; }
}

/** بيشغّل رفع السجل (مرة وحدة بالصفحة) */
export async function startPrintLog() {
  if (!me) {
    const { data } = await sb.auth.getSession();
    me = data.session?.user?.id || null;
  }
  if (!started) {
    started = true;
    window.addEventListener('online', flush);
    setInterval(() => { if (readQ().length) flush(); }, 30000);
  }
  flush();
}

// ---------- الأوامر الجاهزة للشاشات ----------
/** ورقة المطبخ: بتنطبع، وبتنعلّم على الطلب (حتى ما تنطبع تلقائي مرة تانية). بترجع الطلب المحدّث أو null */
export async function printKitchen(cafeId, o, { mark = true } = {}) {
  printThermal(kitchenTpl(o));
  logPrint(cafeId, 'kitchen', o);
  if (!mark || o.ticket_at) return null;
  const { data, error } = await sb.rpc('order_mark_ticket', { p_cafe: cafeId, p_id: o.id });
  if (error) { toast(errText(error), true); return null; }
  return data;
}

/** فاتورة الزبون: بتنعلّم على الطلب وبعدين بتنطبع. o ممكن يكون فيه got/change */
export async function printInvoice(cafeId, o) {
  try { await loadPrintSettings(cafeId); } catch (e) { toast(errText(e), true); return null; }
  const { data, error } = await sb.rpc('order_mark_printed', { p_cafe: cafeId, p_id: o.id });
  if (error) { toast(errText(error), true); return null; }
  const doc = { ...data, got: o.got ?? null, change: o.change ?? null };
  printThermal(receiptTpl(doc));
  logPrint(cafeId, 'invoice', doc);
  return data;
}

/** تقرير الوردية */
export async function printShift(cafeId, sh) {
  try { await loadPrintSettings(cafeId); } catch { /* تُطبع دون اسم المقهى */ }
  printThermal(shiftTpl(sh));
  logPrint(cafeId, 'shift', sh);
}

/** إعادة طباعة ورقة من السجل (بتنكتب عليها «نسخة» وبتنسجّل نسخة جديدة) */
export async function reprint(cafeId, row) {
  try { await loadPrintSettings(cafeId); } catch { /* تجاهل */ }
  const doc = { ...row.snapshot, copy: true };
  if (row.kind === 'shift') { printThermal(shiftTpl(doc)); logPrint(cafeId, 'shift', { ...row.snapshot }); return; }
  printThermal(row.kind === 'kitchen' ? kitchenTpl(doc) : receiptTpl(doc));
  logPrint(cafeId, row.kind, { ...row.snapshot, id: row.order_id ?? undefined });
}
/** قالب ورقة من السجل (للمعاينة) */
export const tplOf = (row) => (row.kind === 'shift' ? shiftTpl(row.snapshot) : row.kind === 'kitchen' ? kitchenTpl(row.snapshot) : receiptTpl(row.snapshot));

/** طلب تجربة (ما بينحفظ) */
export const sampleOrder = () => ({
  no: 'تجربة', kind: 'table', table: 5, created_at: new Date().toISOString(), total: 23000, paid: true, pay_method: 'cash', got: 25000, change: 2000,
  lines: [{ name: 'قهوة تركية', price: 6000, qty: 2, note: 'بلا سكر' }, { name: 'كرواسان', price: 11000, qty: 1, note: '' }],
});
