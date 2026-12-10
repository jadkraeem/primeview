// =========================================================
// تطبيق PrimeView — أداة «إعدادات الطباعة» بتصميم ديلي دوز
// - شكل الفاتورة وعباراتها (للمالك والمدير): بيوصل لكل أجهزة المقهى.
// - قياس الورق والطباعة التلقائية: لهالجهاز بس (لأن الطابعة موصولة فيه).
// - أداة الطباعة المباشرة بلا نافذة (ويندوز).
// =========================================================
import { sb, $, $$, esc, toast, errText, registerSW } from './core.js';
import { bootTool, withBusy } from './kit/kit.js';
import {
  loadPrintSettings, receiptDesign, receiptTpl, kitchenTpl, sampleOrder, RECEIPT_DEFAULT, RECEIPT_STYLES, RECEIPT_MAX,
  getPaper, setPaper, cleanPaper, PAPER_DEFAULT, LIMITS, printThermal, measureThermal, previewThermal,
  autoPrintOn, setAutoPrint, startPrintLog,
} from './kit/print-kit.js';

let cafe = null, root = null, st = null, design = null;
const boss = () => ['owner', 'manager'].includes(cafe.role);
const KINDS = { kitchen: '🎫 ورقة المطبخ', invoice: '🧾 فاتورة الزبون' };
const FIELDS = { font: 'حجم الخط %', min: 'أقل طول للورقة (ملم)', extra: 'فراغ في آخر الورقة (ملم)' };
const FLAGS = { cup: 'رسمة الفنجان بجانب الاسم', price: 'عمود سعر الوحدة', count: 'عدد القطع', totalDark: 'الإجمالي بخلفية سوداء' };

async function start() {
  const r = await bootTool({ sb, active: 'printer', title: '🖨️ إعدادات الطباعة', module: 'orders', label: 'إعدادات الطباعة' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';
  try { st = await loadPrintSettings(cafe.id); } catch (e) {
    root.innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(e))}</p></div>`;
    return;
  }
  design = receiptDesign(st.receipt);
  startPrintLog();
  render();
}

const sampleTpl = (k) => (k === 'kitchen' ? kitchenTpl(sampleOrder()) : receiptTpl(sampleOrder(), st, design));

function render() {
  const p = getPaper();
  root.innerHTML = `<div class="page-head"><h2>إعدادات الطباعة</h2></div>
    ${boss() ? designHTML() : ''}
    <section class="section">
      <h3>⚡ الطباعة التلقائية</h3>
      <label class="switch-row" style="max-width:760px"><input type="checkbox" data-auto ${autoPrintOn() ? 'checked' : ''}>
        <span><b>اطبع ورقة المطبخ تلقائياً لكل طلب جديد من الطاولات</b>
        <small class="muted">تعمل على <b>هذا الجهاز</b> فقط عندما تكون شاشة الطلبات أو المطبخ مفتوحة. فعّلها على جهاز واحد فقط (الموصول بالطابعة) كي لا تُطبع الورقة مرتين.</small></span></label>
    </section>
    <section class="section">
      <h3>📏 قياس الورق</h3>
      <p class="muted" style="margin-bottom:12px">تُحفظ على <b>هذا الجهاز</b> فقط، فاضبطها على الجهاز الموصول بالطابعة.</p>
      <form data-paper novalidate style="max-width:760px">
        <div class="card" style="margin-bottom:12px"><div class="field" style="margin:0"><label for="pr-width">عرض ورق الطابعة</label>
          <select class="input" id="pr-width" name="width">
            <option value="80" ${p.width === 80 ? 'selected' : ''}>80 ملم (العريض)</option>
            <option value="58" ${p.width === 58 ? 'selected' : ''}>58 ملم (الضيق)</option></select></div></div>
        <div class="grid-2 pr-kinds">
          ${Object.entries(KINDS).map(([k, title]) => `<section class="card" data-kind="${k}">
            <h3 style="margin-bottom:10px">${title}</h3>
            ${Object.entries(FIELDS).map(([f, label]) => `<div class="field"><label for="pr-${k}-${f}">${label}</label>
              <input class="input num" id="pr-${k}-${f}" name="${k}_${f}" type="number" inputmode="numeric" dir="ltr" min="${LIMITS[f][0]}" max="${LIMITS[f][1]}" step="1" value="${p[k][f]}"></div>`).join('')}
            <p class="muted" style="font-size:13px;margin-bottom:10px">طول ورقة التجربة: <b class="num" data-len></b> ملم</p>
            <button class="btn btn-sm" type="button" data-test="${k}">🖨️ اطبع تجربة</button>
          </section>`).join('')}
        </div>
        <p class="muted" style="font-size:13px;margin:12px 0">أقصر ورقة هي عرض الورق + ١ (أي ٨١ ملم على ورق ٨٠)، لأن الأقصر منها تُطبع بالعرض. في نافذة الطباعة اختر الهوامش «بلا»، وفي تعريف الطابعة في ويندوز اختر ورق اللفة المستمرة.</p>
        <div class="row"><button class="btn btn-add" type="submit">💾 حفظ</button>
          <button class="btn" type="button" data-reset>استعادة الأصل</button></div>
      </form>
    </section>
    <section class="card" style="max-width:760px">
      <h3 style="margin-bottom:6px">⚡ طباعة مباشرة بدون نافذة (ويندوز)</h3>
      <p class="muted" style="margin-bottom:10px">تجعل الفواتير وأوراق المطبخ تُطبع مباشرة دون ظهور نافذة الطباعة. تُضبط مرة واحدة على الحاسوب الموصول بالطابعة، وتعمل مع التطبيق المثبّت.</p>
      <ol class="kiosk-steps">
        <li>ثبّت التطبيق على الحاسوب (زر التثبيت في شريط عنوان Chrome أو Edge).</li>
        <li>نزّل الأداة: <a class="btn btn-sm btn-gold" href="downloads/primeview-print.bat" download>⬇ أداة الطباعة المباشرة</a></li>
        <li>افتح الملف الذي نزّلته (نقر مزدوج). إذا ظهر تحذير أزرق من ويندوز فاضغط «More info» ثم «Run anyway».</li>
        <li>أغلق كل نوافذ Chrome وEdge، واجعل طابعة الفواتير <b>الطابعة الافتراضية</b> في ويندوز.</li>
        <li>افتح التطبيق من أيقونته واطبع «تجربة» من هنا: يجب أن تُطبع دون نافذة.</li>
      </ol>
      <p class="muted" style="font-size:12px;margin-top:8px">تريد استعادة النافذة؟ <a href="downloads/primeview-print-undo.bat" download>نزّل أداة الاستعادة</a> وشغّلها بالطريقة نفسها.</p>
    </section>`;
  lengths();
  paintPreview();
}

// ---------- شكل الفاتورة (للمالك والمدير) ----------
function designHTML() {
  const d = design;
  const text = (k, label, ph = '', rows = 0) => `<div class="field"><label for="rc-${k}">${label}</label>${rows
    ? `<textarea class="input" id="rc-${k}" name="${k}" rows="${rows}" maxlength="${RECEIPT_MAX[k]}" placeholder="${esc(ph)}">${esc(d[k])}</textarea>`
    : `<input class="input" id="rc-${k}" name="${k}" maxlength="${RECEIPT_MAX[k]}" value="${esc(d[k])}" placeholder="${esc(ph)}"${k === 'phone' ? ' dir="ltr" inputmode="tel"' : ''}>`}</div>`;
  return `<section class="card receipt-design">
    <form data-design novalidate>
      <h3>🧾 شكل الفاتورة وعبارة النهاية</h3>
      <p class="muted" style="font-size:13px;margin-bottom:12px">تُحفظ للمقهى كله وتصل إلى كل أجهزة الكاشير.</p>
      <div class="field"><label>الشكل</label><div class="seg seg-wide">
        ${Object.entries(RECEIPT_STYLES).map(([k, l]) => `<button type="button" class="${d.style === k ? 'on' : ''}" data-style="${k}">${l}</button>`).join('')}</div></div>
      ${text('title', 'الاسم في الأعلى', st.cafe)}
      <div class="field"><label for="rc-size">حجم الاسم</label><select class="input" id="rc-size" name="titleSize">
        <option value="normal" ${d.titleSize === 'normal' ? 'selected' : ''}>عادي</option><option value="big" ${d.titleSize === 'big' ? 'selected' : ''}>كبير</option></select></div>
      ${text('address', 'العنوان (اختياري)', 'مثلاً: دمشق، المزة، شارع الجلاء')}
      ${text('phone', 'رقم المقهى (اختياري)', '+963 ...')}
      ${text('header', 'عبارة تحت الاسم (اختياري)', 'مثلاً: أهلاً وسهلاً', 2)}
      ${text('footer', 'عبارة النهاية', '', 2)}
      ${text('footer2', 'سطر صغير تحتها (اختياري)', 'مثلاً: تابعونا على إنستغرام', 2)}
      <div class="field"><label>ما يظهر في الفاتورة</label><div class="rc-flags">
        ${Object.entries(FLAGS).map(([k, l]) => `<label class="check"><input type="checkbox" name="${k}" ${d[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
      <p class="form-error" role="alert"></p>
      <div class="row"><button class="btn btn-add" type="submit">💾 حفظ شكل الفاتورة</button>
        <button class="btn" type="button" data-design-test>🖨️ اطبع تجربة</button>
        <button class="btn btn-ghost" type="button" data-design-reset>استعادة الأصل</button></div>
    </form>
    <div class="rc-preview"><small class="muted">معاينة</small><div data-preview data-preview-id="receipt"></div></div>
  </section>`;
}
function readDesign() {
  const f = $('[data-design]');
  const d = { style: $('[data-style].on', f)?.dataset.style };
  Object.keys(RECEIPT_DEFAULT).filter((k) => k !== 'style').forEach((k) => {
    d[k] = typeof RECEIPT_DEFAULT[k] === 'boolean' ? f.elements[k].checked : f.elements[k].value;
  });
  return receiptDesign(d);
}
function paintPreview() {
  const host = $('[data-preview]');
  if (host) previewThermal(sampleTpl('invoice'), getPaper(), host);
}
async function saveDesign(btn) {
  const err = $('[data-design] .form-error');
  err.textContent = '';
  withBusy(btn, true);
  const { error } = await sb.rpc('print_settings_save', { p_cafe: cafe.id, p_receipt: design });
  withBusy(btn, false);
  if (error) { err.textContent = errText(error); return; }
  st.receipt = design;
  toast('حُفظ شكل الفاتورة ✓');
}

// ---------- قياس الورق ----------
const readPaper = () => {
  const f = $('[data-paper]');
  return cleanPaper({ width: f.width.value, ...Object.fromEntries(Object.keys(KINDS).map((k) => [k, Object.fromEntries(Object.keys(FIELDS).map((x) => [x, f.elements[`${k}_${x}`].value]))])) });
};
function lengths() {
  const p = readPaper();
  Object.keys(KINDS).forEach((k) => { $(`[data-kind="${k}"] [data-len]`).textContent = measureThermal(sampleTpl(k), p); });
}
function savePaper(p, msg) {
  if (setPaper(p)) toast(msg); else toast('تعذّر الحفظ على هذا الجهاز.', true);
  render();
}

// ---------- الأحداث ----------
const onDesign = () => { design = readDesign(); paintPreview(); };
document.addEventListener('input', (e) => {
  if (e.target.closest('[data-design]')) onDesign();
  else if (e.target.closest('[data-paper]')) lengths();
});
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-auto]')) {
    setAutoPrint(e.target.checked);
    toast(e.target.checked ? 'الطباعة التلقائية مفعّلة على هذا الجهاز ✓' : 'أُوقفت الطباعة التلقائية على هذا الجهاز');
  } else if (e.target.closest('[data-design]')) onDesign();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.matches('[data-design]')) { design = readDesign(); saveDesign(e.target.querySelector('[type=submit]')); }
  else if (e.target.matches('[data-paper]')) savePaper(readPaper(), 'حُفظت إعدادات الورق ✓');
});
document.addEventListener('click', (e) => {
  const sBtn = e.target.closest('[data-style]');
  if (sBtn) { $$('[data-style]').forEach((b) => b.classList.toggle('on', b === sBtn)); onDesign(); return; }
  if (e.target.closest('[data-design-test]')) { design = readDesign(); printThermal(sampleTpl('invoice')); return; }
  if (e.target.closest('[data-design-reset]')) { design = { ...RECEIPT_DEFAULT }; render(); toast('عاد الشكل الأصلي في المعاينة. اضغط «حفظ» لتثبيته.'); return; }
  if (e.target.closest('[data-reset]')) { savePaper(PAPER_DEFAULT, 'استُعيدت الإعدادات الأصلية'); return; }
  const t = e.target.closest('[data-test]');
  if (!t) return;
  setPaper(readPaper());   // تُطبع التجربة بالقيم المكتوبة وتُحفظ
  const k = t.dataset.test;
  render();
  printThermal(sampleTpl(k));
});

registerSW();
start();
