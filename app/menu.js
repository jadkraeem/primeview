// =========================================================
// تطبيق PrimeView — أداة «إدارة المنيو» بتصميم ديلي دوز (بألوان المقهى)
// أقسام وأصناف، صور، «نفد»، ورابط + QR للطاولات.
// الصلاحيات الحقيقية بالقاعدة (menu_* بـ pv_0005)؛ هون الواجهة بس.
// =========================================================
import { sb, $, $$, esc, toast, errText, parseNumber, fmtNum, fmtPrice, mediaUrl, uploadImage, removeImages, registerSW } from './core.js';
import { applyToolsBrand, renderShell, openModal, confirmDialog, withBusy } from './kit/kit.js';
import { artSvg, catCode } from '../js/item-art.js';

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
  cafe = !error && data?.[0];
  if (!cafe) { location.replace('./'); return; }
  applyToolsBrand(cafe);
  root = renderShell($('#app'), { cafe, active: 'menu', title: '🍔 إدارة المنيو' });
  $('#themeBtn').addEventListener('click', toggleTheme);
  $('#logout').addEventListener('click', async () => { await sb.auth.signOut(); location.replace('./'); });

  if (!cafe.modules.menu) {
    const expired = cafe.state === 'expired' && cafe.subscribed?.menu;
    root.innerHTML = `<div class="state"><div style="font-size:40px">🔒</div>
      <h3>${expired ? 'اشتراكك منتهي' : 'المنيو مو ضمن باقتك'}</h3>
      <p>${expired ? 'أصنافك وصورك محفوظة كلها. جدّد اشتراكك وبيرجع المنيو يشتغل متل ما كان.' : 'ضيف أداة المنيو لباقتك لتقدر تستعملها.'}</p>
      <a class="btn btn-add" href="./">رجوع للأدوات</a></div>`;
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
    <div class="edit-bar hidden" data-editbar role="status"><span>✏️ عم تعدّل: <strong data-editname></strong></span>
      <button type="button" class="btn btn-sm" data-cancel>إلغاء التعديل</button></div>
    <form class="panel" data-form novalidate>
      <div class="field field-img"><label>الصورة</label>
        <div class="img-pick"><span class="img-preview" data-preview></span>
          <label class="btn btn-sm">اختيار<input type="file" accept="image/*" class="sr-only" data-img></label>
          <button class="btn btn-sm btn-ghost hidden" type="button" data-img-remove aria-label="شيل الصورة">✕</button></div></div>
      <div class="field"><label for="mi-name">اسم الصنف</label><input class="input" id="mi-name" name="name" maxlength="80" placeholder="مثال: سبانيش لاتيه"></div>
      <div class="field"><label for="mi-cat">القسم</label><select class="input" id="mi-cat" name="category"></select></div>
      <div class="field"><label for="mi-price">السعر (ل.س)</label><input class="input num" id="mi-price" name="price" inputmode="numeric" dir="ltr" placeholder="15000"></div>
      <div class="field field-wide"><label for="mi-desc">وصف قصير (اختياري)</label><input class="input" id="mi-desc" name="description" maxlength="300" placeholder="مثال: بالهيل، تقدّم مع تمر"></div>
      <label class="check"><input type="checkbox" name="available" checked> متوفر هلق</label>
      <button class="btn btn-add" type="submit" data-save>+ إضافة للمنيو</button>
      <p class="form-error" role="alert"></p>
    </form>` : `<div class="page-head"><h2>المنيو</h2></div>
    <p class="note">بتقدر تعلّم الأصناف «نفد» أو «متوفر». تعديل الأسعار والأصناف للمالك أو المدير.</p>`}

    <section class="panel share">
      <div class="qr-box"><canvas data-qr width="300" height="300" role="img" aria-label="كود QR لمنيو مقهاك"></canvas></div>
      <div class="share-text">
        <h3>رابط المنيو للزبائن</h3>
        <p class="muted">هاد الرابط بيفتح المنيو عند زبائنك. أي تعديل هون بيوصلهم فوراً، بلا ما يحدّثوا الصفحة.</p>
        <div class="link-row"><input class="input" dir="ltr" readonly data-link aria-label="رابط المنيو" value="${esc(menuUrl())}">
          <button class="btn btn-sm btn-soft" type="button" data-copy>نسخ</button></div>
        <div class="row">
          <a class="btn btn-sm btn-add" target="_blank" rel="noopener" href="${esc(menuUrl())}">فتح المنيو ↗</a>
          <button class="btn btn-sm" type="button" data-download>تنزيل الـ QR</button>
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

function renderList() {
  const edit = menu.can_edit, list = $('[data-list]');
  const nOut = menu.items.filter((i) => !i.available).length;
  $('[data-count]').textContent = menu.categories.length
    ? `${fmtNum(menu.categories.length)} ${menu.categories.length === 1 ? 'قسم' : 'أقسام'} · ${fmtNum(menu.items.length)} صنف${nOut ? ` · ${fmtNum(nOut)} نفد` : ''}` : '';

  if (!menu.categories.length) {
    list.innerHTML = `<div class="state"><div style="font-size:40px">☕</div><h3>المنيو لسا فاضي</h3>
      <p>${edit ? 'ابدأ بقسم، أو اختار من هدول بضغطة:' : 'صاحب المقهى لسا ما ضاف أصناف.'}</p>
      ${edit ? `<div class="chips">${QUICK.map((q) => `<button class="btn btn-sm btn-soft" type="button" data-quick="${esc(q)}">+ ${esc(q)}</button>`).join('')}</div>` : ''}</div>`;
    return;
  }
  const q = search.trim().toLowerCase();
  const all = orderedItems();
  const shown = all.filter((it) => (filterCat === 'all' || String(it.category_id) === filterCat)
    && (!q || `${it.name} ${it.description || ''}`.toLowerCase().includes(q)));
  if (!shown.length) {
    list.innerHTML = `<div class="state"><h3>${menu.items.length ? 'ما في نتائج' : 'ما في أصناف لسا'}</h3>
      ${!menu.items.length && edit ? '<p>عبّي النموذج فوق واضغط «إضافة للمنيو».</p>' : ''}</div>`;
    return;
  }
  list.innerHTML = `<div class="cards">${shown.map((it) => {
    const sib = menu.items.filter((x) => x.category_id === it.category_id);
    const k = sib.findIndex((x) => x.id === it.id);
    return `<article class="tile${it.available ? '' : ' off'}" data-item="${it.id}">
      <header><b>${esc(it.name)}</b>${it.available ? '<span class="badge badge-ok">متوفر</span>' : '<span class="badge badge-warn">نفد</span>'}</header>
      <div class="tile-media">
        <span class="tile-thumb">${it.image_path ? `<img src="${esc(mediaUrl(it.image_path))}" alt="" loading="lazy">` : artIcon(it)}</span>
        <div style="min-width:0">
          <p class="muted">القسم: <strong>${esc(catName(it.category_id))}</strong></p>
          ${it.description ? `<p class="desc">${esc(it.description)}</p>` : ''}
        </div>
      </div>
      <p class="price num">السعر: ${esc(fmtPrice(it.price))}</p>
      ${edit ? `<div class="row" style="justify-content:space-between"><span class="idx">${String(all.indexOf(it) + 1).padStart(3, '0')}</span>
        <span class="row" style="gap:4px"><button class="btn btn-sm btn-icon" type="button" data-move="${it.id}" data-dir="-1" ${k === 0 ? 'disabled' : ''} aria-label="لفوق بالقسم">↑</button>
        <button class="btn btn-sm btn-icon" type="button" data-move="${it.id}" data-dir="1" ${k === sib.length - 1 ? 'disabled' : ''} aria-label="لتحت بالقسم">↓</button></span></div>` : ''}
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
  $('[data-save]').textContent = '+ إضافة للمنيو';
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
    if (!/^image\//.test(file.type)) { toast('اختار ملف صورة.', true); return; }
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
    if (!menu.categories.length) { err.textContent = 'ضيف قسم أول من زر «🗂️ الأقسام».'; return; }
    if (!name) return bad(f.name, 'اكتب اسم الصنف.');
    if (!f.category.value) return bad(f.category, 'اختار القسم.');
    if (price === null) return bad(f.price, 'اكتب السعر أرقام بس، متل 15000.');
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
      toast(was ? 'تم حفظ التعديل ✓' : `انضاف «${name}» للمنيو ✓`);
      await reload();
    } catch (ex) {
      if (newPath) await removeImages([newPath]);
      err.textContent = ex.message;
    } finally {
      withBusy(btn, false);
    }
  });
}

// ---------- الحالة (متوفر / نفد) ----------
function openStatus(id) {
  const it = menu.items.find((i) => i.id === id);
  const m = openModal(`حالة «${it.name}»`, `<div class="status-opts">
    <button class="btn${it.available ? ' on' : ''}" type="button" data-set="1">✅ متوفر</button>
    <button class="btn${it.available ? '' : ' on'}" type="button" data-set="0">⛔ نفد (بيبيّن للزبون إنو خلص)</button></div>`);
  m.body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-set]');
    if (!b) return;
    const on = b.dataset.set === '1';
    m.close();
    if (on === it.available) return;
    const { error } = await sb.rpc('menu_set_available', { p_cafe: cafe.id, p_id: id, p_on: on });
    if (error) { toast(errText(error), true); return; }
    it.available = on; renderList();
    toast(on ? `«${it.name}» رجع متوفر` : `«${it.name}» صار «نفد» عند الزبائن`);
  });
}

async function deleteItem(id) {
  const it = menu.items.find((i) => i.id === id);
  if (!it || !(await confirmDialog(`بدك تحذف «${it.name}» من المنيو؟`, 'حذف 🗑️'))) return;
  const { data, error } = await sb.rpc('menu_delete_item', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); return; }
  await removeImages([data]);
  if (editing?.id === id) resetForm();
  toast('انحذف الصنف'); await reload();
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
      <button class="btn btn-sm btn-icon" type="button" data-cmove="${c.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="لفوق">↑</button>
      <button class="btn btn-sm btn-icon" type="button" data-cmove="${c.id}" data-dir="1" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="لتحت">↓</button>
      <button class="btn btn-sm btn-icon btn-red" type="button" data-cdel="${c.id}" aria-label="حذف القسم">🗑️</button>
    </form>`).join('')}</div>` : '<p class="muted" style="margin-bottom:10px">ما في أقسام لسا. ابدأ بواحد، أو اختار بضغطة:</p>'}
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
  if (ok) { toast(key === 'new' ? `انضاف قسم «${name}» ✓` : 'تم تعديل اسم القسم ✓'); catModal?.body.querySelector('[data-cat-form="new"] input')?.focus(); }
}
async function onCatClick(e) {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.quick) { if (await saveCat(null, d.quick)) toast(`انضاف قسم «${d.quick}» ✓`); }
  else if (d.cmove) { await move('cat', Number(d.cmove), Number(d.dir)); renderCats(); catModal.body.querySelector(`[data-cmove="${d.cmove}"][data-dir="${d.dir}"]`)?.focus(); }
  else if (d.cdel) await deleteCat(Number(d.cdel));
}
async function deleteCat(id) {
  const c = menu.categories.find((x) => x.id === id);
  const n = menu.items.filter((i) => i.category_id === id).length;
  catModal.close();
  const ok = await confirmDialog(n ? `بدك تحذف قسم «${c.name}» مع ${fmtNum(n)} صنف فيه؟ ما بيرجعوا.` : `بدك تحذف قسم «${c.name}»؟`, 'حذف القسم');
  if (ok) {
    const { data, error } = await sb.rpc('menu_delete_category', { p_cafe: cafe.id, p_id: id });
    if (error) toast(errText(error), true);
    else { await removeImages(data); toast('انحذف القسم'); await reload(); }
  }
  openCats();
}

// ---------- الرابط والـ QR ----------
function qrMatrix(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text, 'Byte'); qr.make();
  return qr;
}
function drawQr(ctx, qr, x, y, size) {
  const n = qr.getModuleCount(), cell = size / (n + 8), off = cell * 4;   // هامش 4 خانات (معيار المسح)
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#111111';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) ctx.fillRect(Math.floor(x + off + c * cell), Math.floor(y + off + r * cell), Math.ceil(cell), Math.ceil(cell));
  }
}
// بطاقة للطباعة أو التنزيل: اسم المقهى + الكود + جملة توضيح
async function qrCard() {
  await document.fonts?.ready;
  const W = 1200, H = 1600, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = cafe.brand_color; ctx.fillRect(0, 0, W, 26);
  ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.fillStyle = '#14201f';
  let fs = 92;
  const head = (s) => `800 ${s}px "Cairo", sans-serif`;
  ctx.font = head(fs);
  while (ctx.measureText(cafe.name).width > W - 140 && fs > 40) { fs -= 4; ctx.font = head(fs); }
  ctx.fillText(cafe.name, W / 2, 190);
  ctx.font = '600 50px "Cairo", sans-serif'; ctx.fillStyle = '#4a5250';
  ctx.fillText('امسح الكود لتشوف المنيو', W / 2, 290);
  drawQr(ctx, qrMatrix(menuUrl()), 150, 360, 900);
  ctx.font = '600 30px "Cairo", sans-serif'; ctx.fillStyle = '#8a8f8b';
  ctx.fillText('PrimeView · برايم فيو', W / 2, 1520);
  return cv;
}
async function copyLink() {
  try { await navigator.clipboard.writeText(menuUrl()); toast('انتسخ الرابط ✓'); }
  catch { $('[data-link]').select(); toast('حدّد الرابط وانسخه', true); }
}
async function downloadQr() {
  const cv = await qrCard();
  cv.toBlob((b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = `menu-qr-${cafe.slug}.png`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}
async function printQr() {
  const src = (await qrCard()).toDataURL('image/png');
  $('#printSheet').innerHTML = Array.from({ length: 4 }, () => `<img src="${src}" alt="">`).join('');
  await Promise.all($$('#printSheet img').map((i) => i.decode().catch(() => {})));
  window.print();
}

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
  else if (d.quick) { if (await saveCat(null, d.quick)) toast(`انضاف قسم «${d.quick}» ✓`); }
  else if (d.status) openStatus(Number(d.status));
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
