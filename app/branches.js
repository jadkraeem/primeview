// =========================================================
// تطبيق PrimeView — أداة «الفروع» (للمالك فقط، مع وحدة «فرع إضافي بنظام موحّد»)
// كل فرع مقهى كامل: منيو وطلبات وموظفون وصندوق ورابط QR خاص به (pv_0023).
// هنا: ملخّص اليوم لكل الفروع معاً، وفتح فرع جديد، وتسميته، ونسخ المنيو إليه، والانتقال إليه.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, registerSW, CAFE_BUCKET, setActiveCafe, cafeSwitchHTML, bindCafeSwitch } from './core.js';
import { bootTool, openModal, confirmDialog, withBusy } from './kit/kit.js';

let cafe = null, root = null, mainId = null, list = null, ov = null, timer = 0;
const fmtTime = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const menuUrl = (slug) => new URL(`../m/?c=${encodeURIComponent(slug)}`, location.href).href;
const nameOf = (c) => (c.main ? `${c.name} (الرئيسي)` : `فرع ${c.label || c.name}`);

async function start() {
  const r = await bootTool({ sb, active: 'branches', title: '🏬 الفروع', module: 'branch', label: 'الفروع' });
  if (!r) return;
  ({ cafe, root } = r);
  mainId = cafe.parent_id || cafe.id;
  root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';
  await load();
  // تحديث الملخّص كل دقيقة والصفحة ظاهرة
  timer = setInterval(() => { if (!document.hidden && !document.querySelector('.modal-backdrop')) load(true); }, 60000);
}

async function load(quiet = false) {
  const [a, b] = await Promise.all([sb.rpc('branches_list', { p_main: mainId }), sb.rpc('branches_overview', { p_main: mainId })]);
  const error = a.error || b.error;
  if (error) {
    if (!quiet) root.innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p><button class="btn" type="button" data-retry>إعادة المحاولة</button></div>`;
    return;
  }
  list = a.data; ov = b.data;
  render();
}

function render() {
  const used = list.branches.length, left = Math.max(list.quota - used, 0);
  root.innerHTML = `<div class="page-head"><h2>الفروع</h2>
      ${left ? '<button class="btn btn-add" type="button" data-new>➕ فتح فرع جديد</button>' : ''}</div>
    <p class="muted" style="margin-bottom:14px">كل فرع له منيو وطلبات وموظفون وصندوق ورابط QR خاص به، والاشتراك واحد للجميع.
      للعمل داخل فرع اختره من القائمة في أعلى الشريط الجانبي أو من زر «افتح».</p>

    <div class="kpis">
      <div class="kpi gold"><small>مبيعات اليوم (كل الفروع)</small><b class="num">${esc(fmtPrice(ov.total_sales))}</b></div>
      <div class="kpi"><small>طلبات اليوم</small><b class="num">${fmtNum(ov.total_orders)}</b></div>
      <div class="kpi"><small>مصاريف اليوم</small><b class="num">${esc(fmtPrice(ov.total_expenses))}</b></div>
      <div class="kpi"><small>الفروع في باقتك</small><b class="num">${fmtNum(used)} / ${fmtNum(list.quota)}</b>
        <span class="kpi-vs">${left ? `يمكنك فتح ${fmtNum(left)} ${left === 1 ? 'فرع' : 'فروع'} بعد` : 'استُخدمت كلها'}</span></div>
    </div>

    <section class="panel stack">
      <h3 style="margin-bottom:10px">اليوم في كل فرع <small class="muted" style="font-weight:500">(يتحدّث كل دقيقة)</small></h3>
      <div class="table-wrap"><table class="data cards-table br-table"><thead><tr>
        <th>الفرع</th><th>المبيعات</th><th>الطلبات</th><th>غير مدفوع</th><th>الوردية</th><th>تنبيهات</th><th></th></tr></thead><tbody>
      ${ov.cafes.map((c) => `<tr data-cafe="${esc(c.id)}">
        <td class="item-name"><b>${esc(nameOf(c))}</b>${c.id === cafe.id ? ' <span class="badge badge-gold" style="font-size:11px">أنت هنا</span>' : ''}</td>
        <td class="num" data-l="المبيعات"><b>${esc(fmtPrice(c.sales))}</b>${c.expenses ? `<br><small class="muted">مصاريف ${esc(fmtPrice(c.expenses))}</small>` : ''}</td>
        <td class="num" data-l="الطلبات">${fmtNum(c.orders)}${c.live ? `<br><small class="muted">${fmtNum(c.live)} قيد التنفيذ</small>` : ''}</td>
        <td class="num" data-l="غير مدفوع">${c.unpaid ? esc(fmtPrice(c.unpaid)) : '—'}</td>
        <td data-l="الوردية">${c.shift ? `<span class="badge badge-ok">مفتوحة</span><br><small class="muted">${esc(c.shift.by || '')} · ${esc(fmtTime(c.shift.at))}</small>` : '<span class="badge">مغلقة</span>'}</td>
        <td data-l="تنبيهات">${[c.approvals ? `<span class="badge badge-warn">🔔 ${fmtNum(c.approvals)} موافقة</span>` : '',
          c.low_stock ? `<span class="badge badge-danger">📦 ${fmtNum(c.low_stock)} مادة ناقصة</span>` : ''].filter(Boolean).join(' ') || '—'}</td>
        <td class="actions">${c.id === cafe.id ? '' : '<button class="btn btn-sm" type="button" data-open>افتح</button>'}</td></tr>`).join('')}
      </tbody></table></div>
    </section>

    <section class="panel stack">
      <h3 style="margin-bottom:10px">إدارة الفروع</h3>
      ${list.branches.length ? `<ul class="br-list">${list.branches.map((b) => `<li data-branch="${esc(b.id)}">
          <div class="br-info"><b>فرع ${esc(b.label || b.name)}</b>
            <small class="muted">${b.items ? `${fmtNum(b.categories)} قسم · ${fmtNum(b.items)} صنف` : 'المنيو فارغ'} · ${b.staff ? `${fmtNum(b.staff)} موظف` : 'لا موظفين بعد'}</small></div>
          <div class="row" style="gap:6px">
            ${b.items || b.categories ? '' : '<button class="btn btn-sm btn-add" type="button" data-copy>📋 نسخ المنيو إليه</button>'}
            <button class="btn btn-sm" type="button" data-link="${esc(b.slug)}">🌐 رابط المنيو</button>
            <button class="btn btn-sm btn-ghost" type="button" data-rename>✏️ تغيير الاسم</button>
          </div></li>`).join('')}</ul>`
        : `<div class="state"><h3>لا توجد فروع بعد</h3><p>افتح أول فرع، ثم انسخ إليه منيو المقهى الرئيسي بضغطة واحدة.</p>
            ${left ? '<button class="btn btn-add" type="button" data-new>➕ فتح فرع جديد</button>' : ''}</div>`}
      ${left ? '' : '<p class="muted" style="margin-top:10px">لإضافة فرع آخر تواصل معنا لزيادة عدد الفروع في باقتك.</p>'}
    </section>`;
}

// ---------- فتح فرع ----------
function newBranch() {
  const m = openModal('فتح فرع جديد', `<form data-new-form novalidate>
      <div class="field"><label for="br-label">اسم الفرع</label>
        <input class="input" id="br-label" name="label" maxlength="40" placeholder="مثال: المزة" required></div>
      <p class="muted" style="margin:8px 0 14px">سيظهر للزبائن باسم «${esc(list.main.name)} — اسم الفرع». يأخذ الفرع شعار المقهى ولونه وإعدادات الفاتورة، ويبدأ بمنيو فارغ.</p>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="submit">فتح الفرع</button></form>`);
  $('[data-new-form]', m.body).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget, btn = f.querySelector('[type=submit]'), label = f.label.value.trim();
    if (label.length < 2) { $('.form-error', f).textContent = 'اكتب اسماً للفرع (حرفان على الأقل).'; return; }
    withBusy(btn, true);
    const { error } = await sb.rpc('branch_create', { p_main: mainId, p_label: label });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    m.close(); toast(`فُتح فرع ${label} ✓`);
    await Promise.all([load(), refreshSwitch()]);
  });
}

function renameBranch(b) {
  const m = openModal('تغيير اسم الفرع', `<form data-rn-form novalidate>
      <div class="field"><label for="br-rn">اسم الفرع</label>
        <input class="input" id="br-rn" name="label" maxlength="40" value="${esc(b.label || '')}" required></div>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="submit">حفظ</button></form>`);
  $('[data-rn-form]', m.body).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget, btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('branch_rename', { p_branch: b.id, p_label: f.label.value.trim() });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    m.close(); toast('حُفظ الاسم ✓');
    await Promise.all([load(), refreshSwitch()]);
  });
}

/** قائمة تبديل الفرع في الشريط الجانبي بعد فتح فرع أو تغيير اسمه */
async function refreshSwitch() {
  const { data } = await sb.rpc('my_cafes');
  const brand = document.querySelector('.side-brand');
  if (!data || !brand) return;
  brand.querySelector('.cafe-switch')?.remove();
  brand.insertAdjacentHTML('beforeend', cafeSwitchHTML(data, cafe, 'side-switch'));
  bindCafeSwitch(brand);
}

// ---------- نسخ المنيو ----------
function copyMenu(b) {
  const sources = ov.cafes.filter((c) => c.id !== b.id);
  const m = openModal(`نسخ المنيو إلى فرع ${b.label || b.name}`, `<form data-copy-form novalidate>
      <div class="field"><label for="br-from">انسخ من</label>
        <select class="input" id="br-from" name="from">${sources.map((c) => `<option value="${esc(c.id)}">${esc(nameOf(c))}</option>`).join('')}</select></div>
      <p class="muted" style="margin:8px 0 14px">تُنسخ الأقسام والأصناف والأسعار والصور وشكل المنيو وأسعار الدولار. بعد النسخ يصبح منيو الفرع مستقلاً: ما تغيّره فيه لا يغيّر الأصل.</p>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="submit">📋 نسخ المنيو</button></form>`);
  $('[data-copy-form]', m.body).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget, btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { data, error } = await sb.rpc('branch_copy_menu', { p_from: f.from.value, p_to: b.id });
    if (error) { withBusy(btn, false); $('.form-error', f).textContent = errText(error); return; }
    // ملفات الصور: نسخة في مجلد الفرع (قاعدة البيانات لا تقبل صورة من مجلد مقهى آخر)
    const failed = [];
    for (const img of data.images || []) {
      const { error: e2 } = await sb.storage.from(CAFE_BUCKET).copy(img.src, img.dst);
      if (e2 && !/exists|duplicate/i.test(e2.message || '')) failed.push(img.dst);
    }
    if (failed.length) await sb.rpc('branch_clear_images', { p_cafe: b.id, p_paths: failed });
    withBusy(btn, false);
    m.close();
    toast(`نُسخ ${fmtNum(data.categories)} قسم و${fmtNum(data.items)} صنف ✓${failed.length ? ` (تعذّر نسخ ${fmtNum(failed.length)} صورة، أضفها من «إدارة المنيو»)` : ''}`, !!failed.length);
    await load();
  });
}

document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  const t = e.target.closest('button');
  if (!t) return;
  if (t.matches('[data-retry]')) { root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>'; load(); return; }
  if (t.matches('[data-new]')) { newBranch(); return; }
  if (t.matches('[data-open]')) {
    const id = t.closest('[data-cafe]').dataset.cafe, c = ov.cafes.find((x) => x.id === id);
    if (!(await confirmDialog(`الانتقال إلى ${nameOf(c)}؟ كل الأدوات ستعمل على هذا الفرع حتى تبدّله من القائمة الجانبية.`, 'انتقال', false))) return;
    setActiveCafe(id); location.href = './';
    return;
  }
  const li = t.closest('[data-branch]');
  const b = li && list.branches.find((x) => x.id === li.dataset.branch);
  if (!b) return;
  if (t.matches('[data-rename]')) renameBranch(b);
  else if (t.matches('[data-copy]')) copyMenu(b);
  else if (t.matches('[data-link]')) {
    try { await navigator.clipboard.writeText(menuUrl(b.slug)); toast('نُسخ رابط منيو الفرع ✓'); }
    catch { toast(menuUrl(b.slug)); }
  }
});
window.addEventListener('pagehide', () => clearInterval(timer));

registerSW();
start();
