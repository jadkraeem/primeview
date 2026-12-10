// =========================================================
// تطبيق PrimeView — أداة «ملصقات NFC» بتصميم ديلي دوز
// رابط لكل طاولة (نفس رابط الـ QR)، وكتابته على ملصق NFC مباشرة من الجوال (أندرويد + Chrome)،
// أو نسخه لتطبيق «NFC Tools» على الآيفون. الزبون بيقرّب جواله من الطاولة فبينفتح المنيو.
// ما في قاعدة بيانات هون: عدد الطاولات من المنيو العام (public_menu).
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, registerSW } from './core.js';
import { bootTool, openModal, withBusy } from './kit/kit.js';
import { setTables, tableText, tableOff } from './kit/tables-kit.js';

let cafe = null, root = null, tables = 0, lock = true;
const canWrite = 'NDEFReader' in window;
const linkFor = (n) => new URL(`../m/?c=${encodeURIComponent(cafe.slug)}${n ? `&t=${n}` : ''}`, location.href).href;

async function start() {
  const r = await bootTool({ sb, active: 'nfc', title: '📶 ملصقات NFC', module: 'nfc', label: 'ملصقات NFC' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';
  try {
    const { data, error } = await sb.rpc('public_menu', { p_slug: cafe.slug });
    if (error) throw error;
    tables = data?.ordering?.tables || 0;
    setTables(data?.ordering?.table_list);
  } catch (e) { toast(errText(e), true); }
  render();
}

function render() {
  const rows = [[0, 'المنيو العام', 'للباب أو الكاونتر أو أي مكان دون طاولة'], ...Array.from({ length: tables }, (_, i) => [i + 1, tableText(fmtNum(i + 1)) + (tableOff(i + 1) ? ' (موقوفة)' : ''), 'يصل الطلب إلى المطبخ برقم هذه الطاولة'])];
  root.innerHTML = `<div class="page-head"><h2>ملصقات NFC</h2></div>
    <section class="panel" style="margin-bottom:14px">
      <h3 style="margin-bottom:8px">كيف تعمل؟</h3>
      <p class="muted" style="margin-bottom:8px">تُلصق ملصق NFC صغيراً على كل طاولة. يقرّب الزبون جواله منه، فيُفتح المنيو فوراً على رقم طاولته دون مسح الرمز.</p>
      ${canWrite ? `<p class="note">✓ يستطيع جوالك الكتابة على الملصقات. اضغط «✍️ اكتب» بجانب الطاولة، وقرّب الملصق من ظهر الجوال.</p>
        <label class="switch-row" style="margin-top:10px"><input type="checkbox" data-lock ${lock ? 'checked' : ''}><span><b>قفل الملصق بعد الكتابة</b><small class="muted">يُنصح به: لا يستطيع أحد تغيير رابطه لاحقاً. انتبه: القفل نهائي.</small></span></label>`
        : `<p class="note">للكتابة من هنا افتح هذه الصفحة على جوال أندرويد بمتصفح Chrome.<br>على آيفون: نزّل تطبيق «NFC Tools» ← Write ← Add a record ← URL ← الصق رابط الطاولة ← Write، ثم قرّب الملصق.</p>`}
    </section>
    ${tables ? '' : '<p class="muted" style="margin-bottom:12px">لا توجد طاولات مفعّلة للطلب. إذا كانت لديك أداة الطلبات، فحدّد عدد الطاولات من «الطلبات ← الطاولات والإعدادات».</p>'}
    <div class="cards" style="grid-template-columns:1fr">${rows.map(([n, title, sub]) => `<article class="card nfc-row" data-n="${n}">
      <div><b>${esc(title)}</b><br><small class="muted">${esc(sub)}</small></div>
      <div class="link-row"><input class="input" dir="ltr" readonly value="${esc(linkFor(n))}" aria-label="رابط ${esc(title)}"></div>
      <div class="row" style="gap:6px;flex-wrap:nowrap">
        ${canWrite ? '<button class="btn btn-sm btn-add" type="button" data-write>✍️ اكتب</button>' : ''}
        <button class="btn btn-sm" type="button" data-copy>نسخ</button></div>
    </article>`).join('')}</div>`;
}

async function write(n, btn) {
  const url = linkFor(n), ctrl = new AbortController();
  const md = openModal(n ? `ملصق طاولة ${fmtNum(n)}` : 'ملصق المنيو العام', `<div style="text-align:center">
    <div style="font-size:48px">📶</div>
    <h3 data-msg style="margin:8px 0">قرّب الملصق من ظهر الجوال…</h3>
    <p class="muted" data-sub>أبقِه ثابتاً حتى تسمع الصوت أو ترى «✓».</p></div>`);
  const msg = (t, s = '') => { md.body.querySelector('[data-msg]').textContent = t; md.body.querySelector('[data-sub]').textContent = s; };
  new MutationObserver((_, ob) => { if (!md.root.isConnected) { ob.disconnect(); ctrl.abort(); } }).observe(document.body, { childList: true });
  withBusy(btn, true);
  try {
    const nd = new window.NDEFReader();
    await nd.write({ records: [{ recordType: 'url', data: url }] }, { signal: ctrl.signal });
    if (lock && nd.makeReadOnly) {
      msg('كُتب ✓ جارٍ قفله…', 'أبقِ الملصق قريباً لحظة أخرى.');
      await nd.makeReadOnly({ signal: ctrl.signal });
    }
    msg('✓ جاهز', 'جرّبه: قرّب جوالاً آخر من الملصق، يجب أن يُفتح المنيو.');
    toast(n ? `كُتب ملصق طاولة ${fmtNum(n)} ✓` : 'كُتب ملصق المنيو ✓');
    setTimeout(() => md.close(), 1800);
  } catch (e) {
    if (e.name === 'AbortError') return;
    msg('لم تنجح الكتابة', e.name === 'NotAllowedError' ? 'اسمح للمتصفح باستخدام NFC، وتأكد أن NFC مفعّل في إعدادات الجوال.'
      : e.name === 'NotSupportedError' ? 'هذا الملصق لا يقبل الكتابة (ربما مقفل). جرّب ملصقاً آخر (NTAG213 أو NTAG215).' : 'قرّب الملصق أكثر وحاول مرة أخرى.');
  } finally { withBusy(btn, false); }
}

document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const n = Number(b.closest('[data-n]')?.dataset.n || 0);
  if (b.dataset.write !== undefined) write(n, b);
  else if (b.dataset.copy !== undefined) {
    try { await navigator.clipboard.writeText(linkFor(n)); toast('نُسخ الرابط ✓'); } catch { toast('تعذّر النسخ. حدّد الرابط وانسخه يدوياً.', true); }
  }
});
document.addEventListener('change', (e) => { if (e.target.matches('[data-lock]')) lock = e.target.checked; });

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
