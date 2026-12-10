// =========================================================
// تطبيق PrimeView — أداة «النسخة الاحتياطية» (من ديلي دوز، للمالك فقط)
// ملف واحد فيه كل بيانات المقهى (دون أسرار)، الآن أو تلقائياً يومياً/أسبوعياً على هذا الجهاز.
// الحفظ والجدولة في kit/backup-kit.js، والتنفيذ التلقائي عند فتح أي أداة على جهاز المالك.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, registerSW } from './core.js';
import { bootTool, withBusy } from './kit/kit.js';
import { DAYS, getPlan, setPlan, getLog, canPickFolder, getFolder, pickFolder, forgetFolder, makeBackup, nextDue } from './kit/backup-kit.js';

let cafe = null, root = null, lastCounts = null, lastFile = null;
const fmtDT = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} م.ب` : `${Math.max(1, Math.round(b / 1024))} ك.ب`);
const NAMES = {
  menu_items: 'أصناف المنيو', menu_categories: 'أقسام المنيو', orders: 'الطلبات', order_lines: 'أسطر الطلبات', shifts: 'الورديات',
  expenses: 'المصاريف', employees: 'الموظفون', salary_payments: 'دفعات الرواتب', inv_materials: 'مواد المخزون', inv_moves: 'حركات المخزون',
  loyalty_cards: 'بطاقات الولاء', offers: 'العروض', cafe_events: 'الفعاليات', audit_log: 'سجل التتبع',
};

async function start() {
  const r = await bootTool({ sb, active: 'backup', title: '💾 النسخة الاحتياطية', module: null, label: 'النسخة الاحتياطية' });
  if (!r) return;
  ({ cafe, root } = r);
  await render();
}

async function render() {
  const plan = getPlan(cafe), log = getLog(cafe);
  const dir = canPickFolder ? await getFolder(cafe) : null;
  const due = plan.mode === 'off' ? null : nextDue(cafe);
  root.innerHTML = `<div class="page-head"><h2>النسخة الاحتياطية</h2></div>
    <p class="muted" style="margin-bottom:14px">بياناتك محفوظة دائماً على خوادمنا. النسخة الاحتياطية نسخة إضافية بين يديك: ملف واحد فيه المنيو والطلبات والورديات والمصاريف والموظفون والرواتب والمخزون والولاء وسجل التتبع.
      لا يحتوي الملف على أسرار (لا رموز دخول ولا روابط سرّية). احفظه في مكان آمن، ولا ترسله لأحد غير موثوق.</p>

    <section class="panel stack">
      <h3>نسخة الآن</h3>
      <button class="btn btn-add" type="button" data-now>⬇️ تنزيل نسخة الآن</button>
      <div data-result></div>
    </section>

    <section class="panel stack">
      <h3>مكان الحفظ</h3>
      ${canPickFolder ? `<p>${dir ? `تُحفظ النسخ في المجلد <b>«${esc(dir.name)}»</b> على هذا الجهاز.` : 'تُحفظ النسخ في مجلد «التنزيلات». يمكنك اختيار مجلد خاص (مثلاً داخل Google Drive أو OneDrive على الكمبيوتر) فتصل النسخة إلى السحابة وحدها.'}</p>
        <div class="row" style="margin-top:10px"><button class="btn" type="button" data-folder>🗂️ ${dir ? 'تغيير المجلد' : 'اختيار مجلد'}</button>
        ${dir ? '<button class="btn btn-ghost" type="button" data-forget>العودة إلى التنزيلات</button>' : ''}</div>`
      : '<p>تُحفظ النسخ في مجلد «التنزيلات» على هذا الجهاز. اختيار مجلد خاص متاح في Chrome أو Edge على الكمبيوتر.</p>'}
    </section>

    <section class="panel stack">
      <h3>نسخة تلقائية على هذا الجهاز</h3>
      <form data-plan class="bk-plan" novalidate>
        <div class="seg" role="radiogroup" aria-label="التكرار">${[['off', 'متوقفة'], ['daily', 'يومياً'], ['weekly', 'أسبوعياً']].map(([k, l]) =>
          `<button type="button" data-mode="${k}" class="${plan.mode === k ? 'on' : ''}" aria-pressed="${plan.mode === k}">${l}</button>`).join('')}</div>
        <div class="row ${plan.mode === 'off' ? 'hidden' : ''}" data-when style="margin-top:12px">
          <select class="input ${plan.mode === 'weekly' ? '' : 'hidden'}" name="day" aria-label="اليوم" style="width:auto">${DAYS.map((d, i) => `<option value="${i}" ${Number(plan.day) === i ? 'selected' : ''}>${d}</option>`).join('')}</select>
          <label class="row" style="gap:6px">الساعة <input class="input num" type="time" name="time" value="${esc(plan.time)}" dir="ltr" style="width:auto"></label>
          <button class="btn btn-add" type="submit">💾 حفظ الموعد</button>
        </div>
      </form>
      <p class="muted" style="margin-top:10px">${plan.mode === 'off' ? 'النسخة التلقائية متوقفة.'
        : `تعمل عندما يكون التطبيق مفتوحاً على هذا الجهاز بحساب المالك. إذا كان مغلقاً في الموعد، تُؤخذ النسخة عند فتحه.${due ? ' <b>نسخة مستحقة الآن، وستُؤخذ خلال لحظات.</b>' : ''}`}</p>
    </section>

    <section class="panel stack">
      <h3>آخر النسخ على هذا الجهاز</h3>
      ${log.length ? `<ul class="bk-log">${log.map((x) => `<li><span>${esc(fmtDT(x.at))}${x.auto ? ' <small class="badge">تلقائية</small>' : ''}</span>
          <small class="muted">${esc(x.where)} · ${esc(fmtSize(x.size))}</small></li>`).join('')}</ul>`
        : '<p class="muted">لم تُؤخذ أي نسخة من هذا الجهاز بعد.</p>'}
    </section>`;
  if (lastCounts) paintResult();
}

function paintResult() {
  const rows = Object.entries(NAMES).filter(([k]) => k in lastCounts).map(([k, l]) => `<li><span>${esc(l)}</span><b class="num">${fmtNum(lastCounts[k])}</b></li>`).join('');
  const share = lastFile && navigator.canShare?.({ files: [lastFile] });
  $('[data-result]').innerHTML = `<p class="bk-ok">✓ حُفظت النسخة. محتواها:</p><ul class="bk-counts">${rows}</ul>
    ${share ? '<button class="btn" type="button" data-share>📤 مشاركة الملف (واتساب أو البريد…)</button>' : ''}`;
}

document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.now !== undefined) {
    withBusy(b, true);
    try {
      const r = await makeBackup(sb, cafe);
      lastCounts = r.counts;
      lastFile = new File([r.blob], r.name, { type: 'application/json' });
      toast(`حُفظت النسخة في ${r.where} ✓`);
      await render();
    } catch (err) { toast(errText(err), true); withBusy(b, false); }
  } else if (b.dataset.share !== undefined) {
    try { await navigator.share({ files: [lastFile], title: lastFile.name }); } catch { /* أُلغيت المشاركة */ }
  } else if (b.dataset.folder !== undefined) {
    try { await pickFolder(cafe); toast('سيُحفظ في هذا المجلد ✓'); await render(); } catch { /* أُلغي الاختيار */ }
  } else if (b.dataset.forget !== undefined) {
    await forgetFolder(cafe); await render();
  } else if (b.dataset.mode) {
    const f = $('[data-plan]'), mode = b.dataset.mode;
    f.querySelectorAll('[data-mode]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    f.querySelector('[data-when]').classList.toggle('hidden', mode === 'off');
    f.day.classList.toggle('hidden', mode !== 'weekly');
    if (mode === 'off') { setPlan(cafe, { ...getPlan(cafe), mode: 'off' }); toast('أُوقفت النسخة التلقائية'); await render(); }
  }
});

document.addEventListener('submit', async (e) => {
  if (!e.target.matches('[data-plan]')) return;
  e.preventDefault();
  const f = e.target, mode = f.querySelector('[data-mode].on')?.dataset.mode || 'off';
  if (!/^\d{2}:\d{2}$/.test(f.time.value)) { toast('اختر الساعة.', true); return; }
  setPlan(cafe, { mode, time: f.time.value, day: Number(f.day.value), since: new Date().toISOString() });
  toast(mode === 'daily' ? `نسخة يومية الساعة ${f.time.value} ✓` : `نسخة كل ${DAYS[Number(f.day.value)]} الساعة ${f.time.value} ✓`);
  await render();
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
