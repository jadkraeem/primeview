// =========================================================
// تطبيق PrimeView — أداة «شبكة الواي فاي» (من ديلي دوز)
// قفل الطلب والنداء من منيو الزبون على شبكة المقهى فقط (بعنوان الإنترنت العام للمقهى).
// تصفّح المنيو يبقى متاحاً للجميع، والكاشير يطلب من أي مكان. التحقق في الخادم (pv_0021).
// المالك والمدير يعدّلان، والكاشير يرى الحالة فقط.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, registerSW } from './core.js';
import { bootTool, withBusy, confirmDialog } from './kit/kit.js';

let cafe = null, root = null, data = null, nets = [], locked = false;

async function start() {
  const r = await bootTool({ sb, active: 'wifi', title: '🛜 شبكة الواي فاي', module: 'orders', label: 'شبكة الواي فاي' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';
  await load();
}

async function load() {
  const { data: d, error } = await sb.rpc('wifi_admin', { p_cafe: cafe.id });
  if (error) { root.innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p><button class="btn" type="button" data-retry>إعادة المحاولة</button></div>`; return; }
  apply(d);
}
function apply(d) {
  data = d; nets = [...d.networks]; locked = d.locked;
  render();
}
const mineListed = () => data.suggested && nets.includes(data.suggested);

function render() {
  const edit = data.can_edit;
  root.innerHTML = `<div class="page-head"><h2>شبكة الواي فاي</h2>
      ${data.locked ? '<span class="badge badge-ok">🔒 القفل مفعّل</span>' : '<span class="badge">🔓 القفل متوقف</span>'}</div>
    <p class="muted" style="margin-bottom:14px">عند تفعيل القفل لا يستطيع الزبون الطلب أو النداء من جواله إلا وهو متصل بشبكة الواي فاي في المقهى، فلا تصل طلبات من خارج المقهى.
      يبقى تصفّح المنيو متاحاً للجميع، والكاشير يسجّل الطلبات من أي مكان.</p>

    <section class="panel stack wifi-me">
      <h3>هذا الجهاز الآن</h3>
      ${data.ip ? `<p>عنوان الإنترنت: <b class="num" dir="ltr">${esc(data.ip)}</b></p>
        <p>${data.ok_now ? (data.locked ? '✅ هذا الجهاز على شبكة مسموحة.' : 'القفل متوقف: يستطيع أي زبون الطلب.')
          : '⚠️ هذا الجهاز ليس على شبكة مسموحة. إن كنت داخل المقهى ومتصلاً بالواي فاي، فقد تغيّر عنوان الشبكة: أضفه من جديد.'}</p>`
      : '<p class="muted">تعذّر معرفة عنوان هذا الجهاز الآن. أعد تحميل الصفحة.</p>'}
    </section>

    ${edit ? `<section class="panel stack">
      <h3>العناوين المسموحة</h3>
      <p class="muted" style="margin-bottom:10px">الطريقة الأسهل: اتصل بواي فاي المقهى من هذا الجهاز، ثم اضغط «أضف شبكة هذا الجهاز». حتى 10 عناوين (مثلاً شبكتان للمقهى).</p>
      <div class="wifi-nets">${nets.length ? nets.map((n, i) => `<span class="wifi-net"><b class="num" dir="ltr">${esc(n)}</b>${n === data.suggested ? ' <small>(هذا الجهاز)</small>' : ''}
          <button class="btn btn-sm btn-ghost" type="button" data-rm="${i}" aria-label="إزالة ${esc(n)}">✕</button></span>`).join('')
        : '<p class="muted">لا توجد عناوين بعد.</p>'}</div>
      <div class="row" style="margin-top:12px">
        ${data.suggested && !mineListed() ? '<button class="btn btn-gold" type="button" data-add-mine>＋ أضف شبكة هذا الجهاز</button>' : ''}
        <input class="input num" dir="ltr" data-manual placeholder="185.12.34.56" aria-label="عنوان يدوي" style="flex:1;min-width:150px;max-width:260px">
        <button class="btn" type="button" data-add-manual>إضافة عنوان</button>
      </div>
    </section>

    <section class="panel stack">
      <label class="check wifi-lock"><input type="checkbox" data-lock ${locked ? 'checked' : ''}> <b>تفعيل القفل: الطلب من شبكة المقهى فقط</b></label>
      <div class="field" style="margin-top:12px"><label for="wifi-msg">الرسالة التي يراها الزبون خارج الشبكة (اختياري)</label>
        <textarea class="input" id="wifi-msg" data-msg maxlength="200" rows="2" placeholder="الطلب متاح فقط من شبكة الواي فاي في المقهى. اتصل بالشبكة ثم أعد المحاولة.">${esc(data.message || '')}</textarea>
        <small class="muted">مثال: «اتصل بشبكة Yasmin-Cafe، وكلمة السر عند الكاشير».</small></div>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="button" data-save>💾 حفظ</button>
    </section>
    <p class="muted wifi-note">ملاحظة: عنوان الإنترنت قد يتغيّر إذا أُعيد تشغيل الراوتر أو غيّرت شركة الإنترنت. إذا اشتكى زبون داخل المقهى أنه لا يستطيع الطلب، افتح هذه الصفحة من جهاز متصل بالواي فاي وأضف شبكته من جديد.</p>`
    : `<section class="panel stack"><p>العناوين المسموحة: <b class="num">${fmtNum(nets.length)}</b></p>
        <p class="muted">تعديل الإعداد للمالك أو المدير. إذا لم يستطع زبون داخل المقهى الطلب، أخبر المدير ليضيف الشبكة من جديد.</p></section>`}`;
}

document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.retry !== undefined) { load(); return; }
  const keepForm = () => ({ lock: $('[data-lock]')?.checked, msg: $('[data-msg]')?.value });
  const restore = (s) => { if ($('[data-lock]')) $('[data-lock]').checked = s.lock; if ($('[data-msg]')) $('[data-msg]').value = s.msg; };
  if (b.dataset.rm !== undefined) {
    const s = keepForm(); nets.splice(Number(b.dataset.rm), 1); locked = s.lock; render(); restore(s);
  } else if (b.dataset.addMine !== undefined) {
    const s = keepForm(); if (!nets.includes(data.suggested)) nets.push(data.suggested); locked = s.lock; render(); restore(s);
  } else if (b.dataset.addManual !== undefined) {
    const v = $('[data-manual]').value.trim();
    if (!/^[\d.:a-fA-F/]{3,50}$/.test(v)) { toast('اكتب عنواناً صحيحاً، مثل 185.12.34.56', true); return; }
    const s = keepForm(); if (!nets.includes(v)) nets.push(v); locked = s.lock; render(); restore(s);
  } else if (b.dataset.save !== undefined) {
    const lock = $('[data-lock]').checked, msg = $('[data-msg]').value.trim(), err = $('.form-error');
    err.textContent = '';
    if (lock && !nets.length) { err.textContent = 'أضف عنوان شبكة واحداً على الأقل قبل تفعيل القفل.'; return; }
    if (lock && data.ip && !mineListed() && !nets.some((n) => n.split('/')[0] === data.ip)) {
      const ok = await confirmDialog('هذا الجهاز ليس ضمن العناوين المسموحة. إن كنت داخل المقهى فربما عنوان الشبكة خطأ، وسيُمنع الزبائن من الطلب. هل تريد الحفظ مع ذلك؟', 'حفظ مع ذلك');
      if (!ok) return;
    }
    withBusy(b, true);
    const { data: d, error } = await sb.rpc('wifi_save', { p_cafe: cafe.id, p_locked: lock, p_networks: nets, p_message: msg });
    withBusy(b, false);
    if (error) { err.textContent = errText(error); return; }
    toast(d.locked ? 'حُفظ ✓ القفل مفعّل' : 'حُفظ ✓ القفل متوقف');
    apply(d);
  }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
