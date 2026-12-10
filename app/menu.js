// =========================================================
// تطبيق PrimeView — أداة «إدارة المنيو» بتصميم ديلي دوز (بألوان المقهى)
// أقسام وأصناف، صور، «نفد»، ورابط + QR للطاولات.
// الصلاحيات الحقيقية بالقاعدة (menu_* بـ pv_0005)؛ هون الواجهة بس.
// =========================================================
import { sb, $, $$, esc, toast, errText, parseNumber, fmtNum, fmtPrice, mediaUrl, uploadImage, removeImages, registerSW, pickCafe } from './core.js';
import { applyToolsBrand, renderShell, openModal, confirmDialog, withBusy } from './kit/kit.js';
import { artSvg, catCode } from '../js/item-art.js';
import { qrMatrix, drawQr, qrCard, printCards, downloadCanvas } from './kit/qr.js';

let cafe = null, root = null;
let menu = { can_edit: false, categories: [], items: [] };
let search = '', filterCat = 'all';
let editing = null, pendingFile = null, removeImg = false;   // حالة النموذج
const QUICK = ['مشروبات ساخنة', 'مشروبات باردة', 'حلويات', 'وجبات خفيفة'];

const menuUrl = () => new URL(`../m/?c=${encodeURIComponent(cafe.slug)}`, location.href).href;
const catName = (id) => menu.categories.find((c) => c.id === id)?.name ?? '—';
const artIcon = (it) => `<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${artSvg(catCode(catName(it.category_id)), it.name)}</svg>`;

// ---------- التحميل ----------
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('./'); return; }
  const { data, error } = await sb.rpc('my_cafes');
  cafe = !error && pickCafe(data);
  if (!cafe) { location.replace('./'); return; }
  applyToolsBrand(cafe);
  root = renderShell($('#app'), { cafe, active: 'menu', title: '🍔 إدارة المنيو', cafes: data });
  $('#themeBtn').addEventListener('click', toggleTheme);
  $('#logout').addEventListener('click', async () => { await sb.auth.signOut(); location.replace('./'); });

  if (!cafe.modules.menu) {
    const expired = cafe.state === 'expired' && cafe.subscribed?.menu;
    root.innerHTML = `<div class="state"><div style="font-size:40px">🔒</div>
      <h3>${expired ? 'اشتراكك منتهي' : 'المنيو ليس ضمن باقتك'}</h3>
      <p>${expired ? 'أصنافك وصورك محفوظة كلها. جدّد اشتراكك ليعود المنيو إلى العمل كما كان.' : 'أضف أداة المنيو إلى باقتك لتتمكن من استخدامها.'}</p>
      <a class="btn btn-add" href="./">العودة إلى الأدوات</a></div>`;
    return;
  }
  $('#top-actions').innerHTML = `<a class="btn btn-sm" id="openMenuTop" target="_blank" rel="noopener" href="${esc(menuUrl())}">فتح المنيو ↗</a>`;
  await loadMenu();
  buildPage();
}

async function loadMenu() {
  const { data, error } = await sb.rpc('menu_admin', { p_cafe: cafe.id });
  if (error) { toast(errText(error), true); return false; }
  menu = data;
  return true;
}
async function reload() { if (await loadMenu()) { fillCats(); renderList(); } }

// ---------- الصفحة ----------
function buildPage() {
  const edit = menu.can_edit;
  root.innerHTML = `
    ${edit ? `<div class="page-head"><h2>إضافة / تعديل عنصر في المنيو</h2>
      <button class="btn" data-cats type="button">🗂️ الأقسام</button></div>
    <div class="edit-bar hidden" data-editbar role="status"><span>✏️ تعديل: <strong data-editname></strong></span>
      <button type="button" class="btn btn-sm" data-cancel>إلغاء التعديل</button></div>
    <form class="panel" data-form novalidate>
      <div class="field field-img"><label>الصورة</label>
        <div class="img-pick"><span class="img-preview" data-preview></span>
          <label class="btn btn-sm">اختيار<input type="file" accept="image/*" class="sr-only" data-img></label>
          <button class="btn btn-sm btn-ghost hidden" type="button" data-img-remove aria-label="احذف الصورة">✕</button></div></div>
      <div class="field"><label for="mi-name">اسم الصنف</label><input class="input" id="mi-name" name="name" maxlength="80" placeholder="مثال: سبانيش لاتيه"></div>
      <div class="field"><label for="mi-cat">القسم</label><select class="input" id="mi-cat" name="category"></select></div>
      <div class="field"><label for="mi-price">السعر (ل.س)</label><input class="input num" id="mi-price" name="price" inputmode="numeric" dir="ltr" placeholder="15000"></div>
      <div class="field field-wide"><label for="mi-desc">وصف قصير (اختياري)</label><input class="input" id="mi-desc" name="description" maxlength="300" placeholder="مثال: بالهيل، تقدّم مع تمر"></div>
      <label class="check"><input type="checkbox" name="available" checked> متوفر الآن</label>
      <button class="btn btn-add" type="submit" data-save>+ إضافة إلى المنيو</button>
      <p class="form-error" role="alert"></p>
    </form>` : `<div class="page-head"><h2>المنيو</h2></div>
    <p class="note">يمكنك تحديد الأصناف «نفد» أو «متوفر». تعديل الأسعار والأصناف من صلاحية المالك أو المدير.</p>`}

    <section class="panel share">
      <div class="qr-box"><canvas data-qr width="300" height="300" role="img" aria-label="رمز QR لمنيو مقهاك"></canvas></div>
      <div class="share-text">
        <h3>رابط المنيو للزبائن</h3>
        <p class="muted">يفتح هذا الرابط المنيو لدى زبائنك. أي تعديل هنا يصلهم فوراً دون تحديث الصفحة.</p>
        <div class="link-row"><input class="input" dir="ltr" readonly data-link aria-label="رابط المنيو" value="${esc(menuUrl())}">
          <button class="btn btn-sm btn-soft" type="button" data-copy>نسخ</button></div>
        <div class="row">
          <a class="btn btn-sm btn-add" target="_blank" rel="noopener" href="${esc(menuUrl())}">فتح المنيو ↗</a>
          <button class="btn btn-sm" type="button" data-download>تنزيل رمز QR</button>
          <button class="btn btn-sm" type="button" data-print>طباعة للطاولات</button>
        </div>
      </div>
    </section>

    <div class="page-head"><h2>عناصر المنيو الحالية</h2>
      <div class="row">
        <input class="input" type="search" data-search placeholder="ابحث عن صنف…" aria-label="بحث عن صنف" style="width:200px">
        <select class="input" data-filter aria-label="القسم" style="width:auto"></select>
      </div></div>
    <p class="muted" data-count style="margin:-6px 0 12px"></p>
    <div data-list></div>`;

  drawQr($('[data-qr]').getContext('2d'), qrMatrix(menuUrl()), 0, 0, 300);
  if (edit) { previewImg(''); bindForm(); }
  fillCats();
  renderList();
}

function fillCats() {
  const f = $('[data-form]');
  if (f) {
    const keep = f.category.value;
    f.category.innerHTML = `<option value="">-- اختر القسم --</option>${menu.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}`;
    f.category.value = menu.categories.some((c) => String(c.id) === keep) ? keep : (menu.categories.length === 1 ? String(menu.categories[0].id) : '');
  }
  if (filterCat !== 'all' && !menu.categories.some((c) => String(c.id) === filterCat)) filterCat = 'all';
  $('[data-filter]').innerHTML = `<option value="all">كل الأقسام</option>${menu.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}`;
  $('[data-filter]').value = filterCat;
}

// الأصناف بترتيب المنيو: القسم ثم ترتيب الصنف
function orderedItems() {
  const rank = new Map(menu.categories.map((c, n) => [c.id, n]));
  return menu.items.map((it, n) => ({ it, n })).sort((a, b) => rank.get(a.it.category_id) - rank.get(b.it.category_id) || a.n - b.n).map((x) => x.it);
}

// حالة الصنف: متوفر، نفد، قريباً، حالة مكتوبة، مخفي
const STATUS = {
  available: { label: 'متوفر', badge: 'badge-ok', icon: '✅', hint: '' },
  sold_out: { label: 'نفد', badge: 'badge-warn', icon: '⛔', hint: 'يظهر للزبون أنه نفد' },
  soon: { label: 'قريباً', badge: 'badge-gold', icon: '⏳', hint: 'يظهر للزبون «قريباً» ولا يُطلب' },
  custom: { label: 'حالة تكتبها', badge: 'badge-gold', icon: '✏️', hint: 'مثلاً: بعد الساعة 5' },
  hidden: { label: 'مخفي', badge: 'badge-danger', icon: '👁️', hint: 'لا يظهر للزبون أبداً' },
};
const statusOf = (it) => (it.available ? 'available' : it.hidden ? 'hidden' : it.off_label === 'قريباً' ? 'soon' : it.off_label ? 'custom' : 'sold_out');
const statusBadge = (it) => { const s = statusOf(it); return `<span class="badge ${STATUS[s].badge}">${esc(s === 'custom' ? it.off_label : STATUS[s].label)}</span>`; };

function renderList() {
  const edit = menu.can_edit, list = $('[data-list]');
  const nOut = menu.items.filter((i) => !i.available).length;
  $('[data-count]').textContent = menu.categories.length
    ? `${fmtNum(menu.categories.length)} ${menu.categories.length === 1 ? 'قسم' : 'أقسام'} · ${fmtNum(menu.items.length)} صنف${nOut ? ` · ${fmtNum(nOut)} غير متوفر` : ''}` : '';

  if (!menu.categories.length) {
    list.innerHTML = `<div class="state"><div style="font-size:40px">☕</div><h3>المنيو فارغ بعد</h3>
      <p>${edit ? 'ابدأ بقسم، أو اختر أحد هذه الأقسام بضغطة:' : 'لم يُضف صاحب المقهى أصنافاً بعد.'}</p>
      ${edit ? `<div class="chips">${QUICK.map((q) => `<button class="btn btn-sm btn-soft" type="button" data-quick="${esc(q)}">+ ${esc(q)}</button>`).join('')}</div>` : ''}</div>`;
    return;
  }
  const q = search.trim().toLowerCase();
  const all = orderedItems();
  const shown = all.filter((it) => (filterCat === 'all' || String(it.category_id) === filterCat)
    && (!q || `${it.name} ${it.description || ''}`.toLowerCase().includes(q)));
  if (!shown.length) {
    list.innerHTML = `<div class="state"><h3>${menu.items.length ? 'لا توجد نتائج' : 'لا توجد أصناف بعد'}</h3>
      ${!menu.items.length && edit ? '<p>املأ النموذج في الأعلى واضغط «إضافة إلى المنيو».</p>' : ''}</div>`;
    return;
  }
  const catBar = filterCat !== 'all' && !q
    ? `<div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="muted">${esc(catName(Number(filterCat)))}: ${fmtNum(shown.length)} صنف</span>
        <button class="btn btn-sm" type="button" data-cat-status="${esc(filterCat)}">حالة القسم كامل ▾</button></div>` : '';
  list.innerHTML = `${catBar}<div class="cards">${shown.map((it) => {
    const sib = menu.items.filter((x) => x.category_id === it.category_id);
    const k = sib.findIndex((x) => x.id === it.id);
    return `<article class="tile${it.available ? '' : ' off'}" data-item="${it.id}">
      <header><b>${esc(it.name)}</b>${statusBadge(it)}</header>
      <div class="tile-media">
        <span class="tile-thumb">${it.image_path ? `<img src="${esc(mediaUrl(it.image_path))}" alt="" loading="lazy">` : artIcon(it)}</span>
        <div style="min-width:0">
          <p class="muted">القسم: <strong>${esc(catName(it.category_id))}</strong></p>
          ${it.description ? `<p class="desc">${esc(it.description)}</p>` : ''}
        </div>
      </div>
      <p class="price num">السعر: ${it.offer_price != null ? `${esc(fmtPrice(it.offer_price))} <s class="muted">${esc(fmtNum(it.price))}</s> <span class="badge badge-gold">عرض</span>` : esc(fmtPrice(it.price))}</p>
      ${edit ? `<div class="row" style="justify-content:space-between"><span class="idx">${String(all.indexOf(it) + 1).padStart(3, '0')}</span>
        <span class="row" style="gap:4px"><button class="btn btn-sm btn-icon" type="button" data-move="${it.id}" data-dir="-1" ${k === 0 ? 'disabled' : ''} aria-label="إلى الأعلى في القسم">↑</button>
        <button class="btn btn-sm btn-icon" type="button" data-move="${it.id}" data-dir="1" ${k === sib.length - 1 ? 'disabled' : ''} aria-label="إلى الأسفل في القسم">↓</button></span></div>` : ''}
      <footer>
        <button class="btn btn-sm ${it.available ? 'btn-warn' : 'btn-ok'}" data-status="${it.id}" type="button">الحالة ▾</button>
        ${edit ? `<button class="btn btn-sm btn-soft" data-edit="${it.id}" type="button">تعديل ✏️</button>
        <button class="btn btn-sm btn-red" data-del="${it.id}" type="button">حذف 🗑️</button>` : ''}
      </footer>
    </article>`;
  }).join('')}</div>`;
}

// ---------- نموذج الصنف ----------
function previewImg(src) {
  $('[data-preview]').innerHTML = src ? `<img src="${esc(src)}" alt="">` : '<span aria-hidden="true">📷</span>';
  $('[data-img-remove]').classList.toggle('hidden', !src);
}
function resetForm() {
  const f = $('[data-form]');
  editing = null; pendingFile = null; removeImg = false;
  const cat = f.category.value;
  f.reset(); f.category.value = cat;
  previewImg('');
  $('.form-error', f).textContent = '';
  $('[data-save]').textContent = '+ إضافة إلى المنيو';
  $('[data-editbar]').classList.add('hidden');
}
function startEdit(id) {
  const it = menu.items.find((i) => i.id === id), f = $('[data-form]');
  if (!it) return;
  resetForm();
  editing = it;
  f.name.value = it.name; f.price.value = String(it.price); f.category.value = String(it.category_id);
  f.description.value = it.description || ''; f.available.checked = it.available;
  previewImg(it.image_path ? mediaUrl(it.image_path) : '');
  $('[data-save]').textContent = '💾 حفظ التعديل';
  $('[data-editname]').textContent = it.name;
  $('[data-editbar]').classList.remove('hidden');
  f.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  f.name.focus({ preventScroll: true });
}

function bindForm() {
  const f = $('[data-form]'), err = $('.form-error', f);
  $('[data-img]').addEventListener('change', (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('اختر ملف صورة.', true); return; }
    pendingFile = file; removeImg = false;
    previewImg(URL.createObjectURL(file));
  });
  $('[data-img-remove]').addEventListener('click', () => { pendingFile = null; removeImg = true; previewImg(''); });
  $('[data-cancel]').addEventListener('click', resetForm);

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('[data-save]');
    const bad = (el, msg) => { err.textContent = msg; el.focus(); };
    const name = f.name.value.trim(), price = parseNumber(f.price.value);
    if (!menu.categories.length) { err.textContent = 'أضف قسماً أولاً من زر «🗂️ الأقسام».'; return; }
    if (!name) return bad(f.name, 'اكتب اسم الصنف.');
    if (!f.category.value) return bad(f.category, 'اختر القسم.');
    if (price === null) return bad(f.price, 'اكتب السعر بالأرقام فقط، مثل 15000.');
    err.textContent = '';
    withBusy(btn, true);
    let newPath = null;
    const was = editing;
    try {
      if (pendingFile) newPath = await uploadImage(cafe.id, pendingFile, 900);
      const old = was?.image_path || '';
      const image_path = newPath ?? (removeImg ? '' : old);
      const item = { category_id: Number(f.category.value), name, description: f.description.value.trim(), price, image_path, available: f.available.checked };
      if (was) item.id = was.id;
      const { error } = await sb.rpc('menu_save_item', { p_cafe: cafe.id, p_item: item });
      if (error) throw new Error(errText(error));
      if (old && old !== image_path) await removeImages([old]);
      resetForm();
      toast(was ? 'تم حفظ التعديل ✓' : `أُضيف «${name}» إلى المنيو ✓`);
      await reload();
    } catch (ex) {
      if (newPath) await removeImages([newPath]);
      err.textContent = ex.message;
    } finally {
      withBusy(btn, false);
    }
  });
}

// ---------- الحالة: صنف واحد أو القسم كامل ----------
function openStatus(ids, title) {
  const list = menu.items.filter((i) => ids.includes(i.id));
  if (!list.length) return;
  const cur = list.length === 1 ? statusOf(list[0]) : null;
  const counts = list.length > 1 ? Object.entries(list.reduce((a, it) => { const s = statusOf(it); a[s] = (a[s] || 0) + 1; return a; }, {}))
    .map(([s, n]) => `${STATUS[s].label}: ${fmtNum(n)}`).join(' · ') : '';
  const m = openModal(title, `${counts ? `<p class="muted" style="margin-bottom:10px">${fmtNum(list.length)} صنف الآن: ${esc(counts)}</p>` : ''}
    <div class="status-opts">${Object.entries(STATUS).map(([k, s]) => `<button class="btn${cur === k ? ' on' : ''}" type="button" data-set="${k}">
      ${s.icon} ${esc(s.label)}${s.hint ? ` <small class="muted">(${esc(s.hint)})</small>` : ''}</button>`).join('')}</div>
    <form class="hidden" data-custom novalidate style="margin-top:12px">
      <div class="field"><label for="st-label">الحالة التي تظهر للزبون (حتى 30 حرفاً)</label>
        <input class="input" id="st-label" name="label" maxlength="30" value="${esc(cur === 'custom' ? list[0].off_label : '')}" placeholder="مثلاً: بعد الساعة 5"></div>
      <button class="btn btn-add" type="submit">💾 حفظ</button></form>`);
  const apply = async (status, label = null) => {
    const { error } = await sb.rpc('menu_set_status', { p_cafe: cafe.id, p_ids: list.map((i) => i.id), p_status: status, p_label: label });
    if (error) { toast(errText(error), true); return; }
    m.close();
    list.forEach((it) => {
      it.available = status === 'available'; it.hidden = status === 'hidden';
      it.off_label = status === 'soon' ? 'قريباً' : status === 'custom' ? label : null;
    });
    renderList();
    toast(list.length > 1 ? `حُدّثت حالة ${fmtNum(list.length)} صنف: ${status === 'custom' ? label : STATUS[status].label}`
      : `«${list[0].name}»: ${status === 'custom' ? label : STATUS[status].label}`);
  };
  m.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-set]');
    if (!b) return;
    if (b.dataset.set === 'custom') { const f = m.body.querySelector('[data-custom]'); f.classList.remove('hidden'); f.label.focus(); return; }
    if (list.length === 1 && b.dataset.set === cur) { m.close(); return; }
    apply(b.dataset.set);
  });
  m.body.querySelector('[data-custom]').addEventListener('submit', (e) => {
    e.preventDefault();
    const label = e.target.label.value.trim();
    if (!label) { toast('اكتب الحالة.', true); e.target.label.focus(); return; }
    apply('custom', label);
  });
}

async function deleteItem(id) {
  const it = menu.items.find((i) => i.id === id);
  if (!it || !(await confirmDialog(`هل تريد حذف «${it.name}» من المنيو؟`, 'حذف 🗑️'))) return;
  const { data, error } = await sb.rpc('menu_delete_item', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); return; }
  await removeImages([data]);
  if (editing?.id === id) resetForm();
  toast('حُذف الصنف'); await reload();
}

// ---------- الترتيب (أسهم: أسهل على الجوال من السحب) ----------
async function move(kind, id, dir) {
  const list = kind === 'cat' ? menu.categories : menu.items.filter((i) => i.category_id === menu.items.find((x) => x.id === id).category_id);
  const from = list.findIndex((x) => x.id === id), to = from + dir;
  if (to < 0 || to >= list.length) return;
  const ids = list.map((x) => x.id);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  // نعرض الترتيب الجديد فوراً، والقاعدة وراه
  if (kind === 'cat') menu.categories = ids.map((x) => menu.categories.find((c) => c.id === x));
  else menu.items = [...menu.items.filter((i) => !ids.includes(i.id)), ...ids.map((x) => menu.items.find((i) => i.id === x))];
  const { error } = await sb.rpc('menu_reorder', { p_cafe: cafe.id, p_kind: kind, p_ids: ids });
  if (error) { toast(errText(error), true); await loadMenu(); }
  fillCats(); renderList();
  return true;
}

// ---------- نافذة الأقسام ----------
let catModal = null;
function openCats() {
  catModal = openModal('🗂️ الأقسام', '<div data-cats-body></div>', { wide: true });
  renderCats();
  catModal.body.addEventListener('click', onCatClick);
  catModal.body.addEventListener('submit', onCatSubmit);
}
function renderCats() {
  const box = catModal?.body.querySelector('[data-cats-body]');
  if (!box) return;
  const cats = menu.categories;
  box.innerHTML = `${cats.length ? `<div class="cat-list">${cats.map((c, i) => `
    <form class="cat-line" data-cat-form="${c.id}">
      <input class="input" name="name" maxlength="60" value="${esc(c.name)}" aria-label="اسم القسم">
      <small class="muted">${fmtNum(menu.items.filter((x) => x.category_id === c.id).length)} صنف</small>
      <button class="btn btn-sm btn-icon" type="submit" aria-label="حفظ الاسم">💾</button>
      <button class="btn btn-sm btn-icon" type="button" data-cmove="${c.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="إلى الأعلى">↑</button>
      <button class="btn btn-sm btn-icon" type="button" data-cmove="${c.id}" data-dir="1" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="إلى الأسفل">↓</button>
      <button class="btn btn-sm btn-icon btn-red" type="button" data-cdel="${c.id}" aria-label="حذف القسم">🗑️</button>
    </form>`).join('')}</div>` : '<p class="muted" style="margin-bottom:10px">لا توجد أقسام بعد. ابدأ بقسم، أو اختر بضغطة:</p>'}
    <form class="cat-add" data-cat-form="new">
      <input class="input" name="name" maxlength="60" placeholder="اسم قسم جديد، مثلاً: مشروبات ساخنة" aria-label="اسم قسم جديد">
      <button class="btn btn-add" type="submit">+ إضافة</button>
    </form>
    ${cats.length ? '' : `<div class="chips">${QUICK.map((q) => `<button class="btn btn-sm btn-soft" type="button" data-quick="${esc(q)}">+ ${esc(q)}</button>`).join('')}</div>`}
    <p class="form-error" role="alert" style="margin-top:10px"></p>`;
}
async function saveCat(id, name) {
  const { error } = await sb.rpc('menu_save_category', { p_cafe: cafe.id, p_id: id, p_name: name });
  if (error) { toast(errText(error), true); return false; }
  await reload(); renderCats();
  return true;
}
async function onCatSubmit(e) {
  e.preventDefault();
  const f = e.target, key = f.dataset.catForm, name = f.name.value.trim();
  if (!name) { f.name.focus(); return; }
  const btn = $('button[type=submit]', f);
  withBusy(btn, true);
  const ok = await saveCat(key === 'new' ? null : Number(key), name);
  withBusy(btn, false);
  if (ok) { toast(key === 'new' ? `أُضيف قسم «${name}» ✓` : 'تم تعديل اسم القسم ✓'); catModal?.body.querySelector('[data-cat-form="new"] input')?.focus(); }
}
async function onCatClick(e) {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.quick) { if (await saveCat(null, d.quick)) toast(`أُضيف قسم «${d.quick}» ✓`); }
  else if (d.cmove) { await move('cat', Number(d.cmove), Number(d.dir)); renderCats(); catModal.body.querySelector(`[data-cmove="${d.cmove}"][data-dir="${d.dir}"]`)?.focus(); }
  else if (d.cdel) await deleteCat(Number(d.cdel));
}
async function deleteCat(id) {
  const c = menu.categories.find((x) => x.id === id);
  const n = menu.items.filter((i) => i.category_id === id).length;
  catModal.close();
  const ok = await confirmDialog(n ? `هل تريد حذف قسم «${c.name}» مع ${fmtNum(n)} صنف فيه؟ لا يمكن استرجاعها.` : `هل تريد حذف قسم «${c.name}»؟`, 'حذف القسم');
  if (ok) {
    const { data, error } = await sb.rpc('menu_delete_category', { p_cafe: cafe.id, p_id: id });
    if (error) toast(errText(error), true);
    else { await removeImages(data); toast('حُذف القسم'); await reload(); }
  }
  openCats();
}

// ---------- الرابط والـ QR ----------
async function copyLink() {
  try { await navigator.clipboard.writeText(menuUrl()); toast('نُسخ الرابط ✓'); }
  catch { $('[data-link]').select(); toast('حدّد الرابط وانسخه', true); }
}
async function downloadQr() { downloadCanvas(await qrCard(cafe, menuUrl()), `menu-qr-${cafe.slug}.png`); }
async function printQr() { const cv = await qrCard(cafe, menuUrl()); await printCards([cv, cv, cv, cv]); }

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('pv-theme', next); } catch { /* تجاهل */ }
}

// ---------- الأحداث (على الصفحة كلها: المحتوى بيتبنى من جديد) ----------
document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.cats !== undefined) openCats();
  else if (d.quick) { if (await saveCat(null, d.quick)) toast(`أُضيف قسم «${d.quick}» ✓`); }
  else if (d.status) { const it = menu.items.find((i) => i.id === Number(d.status)); openStatus([it.id], `حالة «${it.name}»`); }
  else if (d.catStatus) openStatus(menu.items.filter((i) => String(i.category_id) === d.catStatus).map((i) => i.id), `حالة القسم كامل: ${catName(Number(d.catStatus))}`);
  else if (d.edit) startEdit(Number(d.edit));
  else if (d.del) deleteItem(Number(d.del));
  else if (d.move) move('item', Number(d.move), Number(d.dir)).then(() => $(`[data-move="${d.move}"][data-dir="${d.dir}"]`)?.focus());
  else if (d.copy !== undefined) copyLink();
  else if (d.download !== undefined) downloadQr();
  else if (d.print !== undefined) printQr();
});
document.addEventListener('input', (e) => { if (e.target.matches?.('[data-search]')) { search = e.target.value; renderList(); } });
document.addEventListener('change', (e) => { if (e.target.matches?.('[data-filter]')) { filterCat = e.target.value; renderList(); } });

registerSW();
start().catch(() => { toast('تعذّر التحميل. تأكد من الإنترنت.', true); });
