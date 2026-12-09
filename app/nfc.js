// =========================================================
// تطبيق PrimeView — أداة «ملصقات NFC» بتصميم ديلي دوز
// رابط لكل طاولة (نفس رابط الـ QR)، وكتابته على ملصق NFC مباشرة من الجوال (أندرويد + Chrome)،
// أو نسخه لتطبيق «NFC Tools» على الآيفون. الزبون بيقرّب جواله من الطاولة فبينفتح المنيو.
// ما في قاعدة بيانات هون: عدد الطاولات من المنيو العام (public_menu).
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, registerSW } from './core.js';
import { bootTool, openModal, withBusy } from './kit/kit.js';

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
  } catch (e) { toast(errText(e), true); }
  render();
}

function render() {
  const rows = [[0, 'المنيو العام', 'للباب، الكاونتر، أو أي مكان بلا طاولة'], ...Array.from({ length: tables }, (_, i) => [i + 1, `طاولة ${fmtNum(i + 1)}`, 'الطلب بيوصل للمطبخ برقم هالطاولة'])];
  root.innerHTML = `<div class="page-head"><h2>ملصقات NFC</h2></div>
    <section class="panel" style="margin-bottom:14px">
      <h3 style="margin-bottom:8px">كيف بتشتغل؟</h3>
      <p class="muted" style="margin-bottom:8px">بتلزق ملصق NFC صغير على كل طاولة. الزبون بيقرّب جواله منه، فبينفتح المنيو فوراً على رقم طاولته، بلا ما يصوّر الكود.</p>
      ${canWrite ? `<p class="note">✓ جوالك بيقدر يكتب على الملصقات. اضغط «✍️ اكتب» جنب الطاولة، وقرّب الملصق من ظهر الجوال.</p>
        <label class="switch-row" style="margin-top:10px"><input type="checkbox" data-lock ${lock ? 'checked' : ''}><span><b>اقفل الملصق بعد الكتابة</b><small class="muted">منصح فيه: ما حدا بيقدر يغيّر رابطه بعدين. بس انتبه: القفل نهائي.</small></span></label>`
        : `<p class="note">للكتابة من هون افتح هالصفحة على جوال أندرويد بمتصفح Chrome.<br>على الآيفون: نزّل تطبيق «NFC Tools» ← Write ← Add a record ← URL ← الصق رابط الطاولة ← Write، وقرّب الملصق.</p>`}
    </section>
    ${tables ? '' : '<p class="muted" style="margin-bottom:12px">ما في طاولات مفعّلة للطلب. إذا عندك أداة الطلبات، حدّد عدد الطاولات من «الطلبات ← الطاولات والإعدادات».</p>'}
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
    <p class="muted" data-sub>خليه ثابت لحد ما تسمع الصوت أو تشوف «✓».</p></div>`);
  const msg = (t, s = '') => { md.body.querySelector('[data-msg]').textContent = t; md.body.querySelector('[data-sub]').textContent = s; };
  new MutationObserver((_, ob) => { if (!md.root.isConnected) { ob.disconnect(); ctrl.abort(); } }).observe(document.body, { childList: true });
  withBusy(btn, true);
  try {
    const nd = new window.NDEFReader();
    await nd.write({ records: [{ recordType: 'url', data: url }] }, { signal: ctrl.signal });
    if (lock && nd.makeReadOnly) {
      msg('انكتب ✓ هلق عم نقفله…', 'خلي الملصق قريب لحظة كمان.');
      await nd.makeReadOnly({ signal: ctrl.signal });
    }
    msg('✓ جاهز', 'جرّبه: قرّب جوال تاني من الملصق، لازم ينفتح المنيو.');
    toast(n ? `انكتب ملصق طاولة ${fmtNum(n)} ✓` : 'انكتب ملصق المنيو ✓');
    setTimeout(() => md.close(), 1800);
  } catch (e) {
    if (e.name === 'AbortError') return;
    msg('ما زبطت الكتابة', e.name === 'NotAllowedError' ? 'اسمح للمتصفح يستعمل NFC، وتأكد إنو الـ NFC شغّال بإعدادات الجوال.'
      : e.name === 'NotSupportedError' ? 'هالملصق ما بيقبل الكتابة (يمكن مقفول). جرّب ملصق تاني (NTAG213 أو NTAG215).' : 'قرّب الملصق أكتر وجرّب مرة تانية.');
  } finally { withBusy(btn, false); }
}

document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const n = Number(b.closest('[data-n]')?.dataset.n || 0);
  if (b.dataset.write !== undefined) write(n, b);
  else if (b.dataset.copy !== undefined) {
    try { await navigator.clipboard.writeText(linkFor(n)); toast('انتسخ الرابط ✓'); } catch { toast('ما قدرنا ننسخ. حدد الرابط وانسخه يدوي.', true); }
  }
});
document.addEventListener('change', (e) => { if (e.target.matches('[data-lock]')) lock = e.target.checked; });

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
