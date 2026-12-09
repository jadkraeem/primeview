// =========================================================
// تطبيق PrimeView — أداة المنيو: أقسام وأصناف، صور، «نفد»، ورابط + QR للطاولات
// الصلاحيات الحقيقية بالقاعدة (menu_* بـ pv_0005)؛ هون الواجهة بس.
// =========================================================
import { sb, $, $$, esc, toast, busy, errText, parseNumber, fmtNum, fmtPrice, mediaUrl, uploadImage, removeImages,
  applyBrand, cafeMarkHTML, bindThemeButton, registerSW } from './core.js';

let cafe = null;
let menu = { can_edit: false, categories: [], items: [] };
const QUICK = ['مشروبات ساخنة', 'مشروبات باردة', 'حلويات', 'وجبات خفيفة'];

function show(id) { ['loading', 'blocked', 'editor'].forEach((x) => $(`#${x}`).classList.toggle('hidden', x !== id)); }
const menuUrl = () => new URL(`../m/?c=${encodeURIComponent(cafe.slug)}`, location.href).href;

// ---------- التحميل ----------
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('./'); return; }
  const { data, error } = await sb.rpc('my_cafes');
  cafe = !error && data?.[0];
  if (!cafe) { location.replace('./'); return; }
  applyBrand(cafe);
  $('#cafeMark').innerHTML = cafeMarkHTML(cafe);
  $('#cafeName').textContent = cafe.name;
  if (!cafe.modules.menu) {
    const expired = cafe.state === 'expired' && cafe.subscribed?.menu;
    $('#blockedTitle').textContent = expired ? 'اشتراكك منتهي' : 'المنيو مو ضمن باقتك';
    $('#blockedText').textContent = expired
      ? 'أصنافك وصورك محفوظة كلها. جدّد اشتراكك وبيرجع المنيو يشتغل متل ما كان.'
      : 'ضيف أداة المنيو لباقتك لتقدر تستعملها.';
    show('blocked'); return;
  }
  await loadMenu();
  renderShare();
  show('editor');
}

async function loadMenu() {
  const { data, error } = await sb.rpc('menu_admin', { p_cafe: cafe.id });
  if (error) { toast(errText(error), true); return; }
  menu = data;
  render();
}

// ---------- العرض ----------
function render() {
  const edit = menu.can_edit;
  $$('.edit-only').forEach((el) => el.classList.toggle('hidden', !edit));
  $('#readonlyNote').classList.toggle('hidden', edit);
  const nItems = menu.items.length, nOut = menu.items.filter((i) => !i.available).length;
  $('#menuCount').textContent = menu.categories.length
    ? `${fmtNum(menu.categories.length)} ${menu.categories.length === 1 ? 'قسم' : 'أقسام'} · ${fmtNum(nItems)} صنف${nOut ? ` · ${fmtNum(nOut)} نفد` : ''}`
    : '';

  if (!menu.categories.length) {
    $('#menuList').innerHTML = `<div class="empty-card">
      <span class="empty-ico" aria-hidden="true">☕</span>
      <h3>المنيو لسا فاضي</h3>
      <p class="muted">${edit ? 'ابدأ بقسم، أو اختار من هدول بضغطة:' : 'صاحب المقهى لسا ما ضاف أصناف.'}</p>
      ${edit ? `<div class="chips">${QUICK.map((q) => `<button class="chip" type="button" data-quick="${esc(q)}">+ ${esc(q)}</button>`).join('')}</div>` : ''}
    </div>`;
    return;
  }

  const cats = menu.categories;
  $('#menuList').innerHTML = cats.map((c, ci) => {
    const items = menu.items.filter((i) => i.category_id === c.id);
    return `<section class="mcat" data-cat="${c.id}">
      <header class="mcat-head">
        <h3>${esc(c.name)} <small class="muted">${fmtNum(items.length)}</small></h3>
        ${edit ? `<div class="tools">
          <button class="mini" type="button" data-move-cat="${c.id}" data-dir="-1" ${ci === 0 ? 'disabled' : ''} aria-label="القسم لفوق">↑</button>
          <button class="mini" type="button" data-move-cat="${c.id}" data-dir="1" ${ci === cats.length - 1 ? 'disabled' : ''} aria-label="القسم لتحت">↓</button>
          <button class="mini" type="button" data-edit-cat="${c.id}" aria-label="تعديل اسم القسم">✎</button>
          <button class="mini danger" type="button" data-del-cat="${c.id}" aria-label="حذف القسم">🗑</button>
        </div>` : ''}
      </header>
      <div class="mitems">${items.map((it, ii) => itemRow(it, ii, items.length, edit)).join('') || '<p class="muted empty-row">ما في أصناف بهالقسم لسا.</p>'}</div>
      ${edit ? `<button class="add-item" type="button" data-add-item="${c.id}">+ صنف بـ«${esc(c.name)}»</button>` : ''}
    </section>`;
  }).join('');
}

function itemRow(it, idx, total, edit) {
  const thumb = it.image_path ? `<img src="${esc(mediaUrl(it.image_path))}" alt="" loading="lazy">` : esc([...it.name][0] || '•');
  return `<div class="mitem${it.available ? '' : ' out'}" data-item="${it.id}">
    <button class="mitem-main" type="button" ${edit ? `data-edit-item="${it.id}"` : 'disabled'}>
      <span class="thumb">${thumb}</span>
      <span class="mi-text"><b>${esc(it.name)}</b>${it.description ? `<small>${esc(it.description)}</small>` : ''}</span>
      <span class="num price">${esc(fmtPrice(it.price))}</span>
    </button>
    <label class="switch" title="${it.available ? 'متوفر' : 'نفد'}">
      <input type="checkbox" data-avail="${it.id}" ${it.available ? 'checked' : ''} aria-label="${esc(it.name)}: متوفر">
      <span class="track" aria-hidden="true"></span><em>${it.available ? 'متوفر' : 'نفد'}</em>
    </label>
    ${edit ? `<div class="tools vert">
      <button class="mini" type="button" data-move-item="${it.id}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} aria-label="لفوق">↑</button>
      <button class="mini" type="button" data-move-item="${it.id}" data-dir="1" ${idx === total - 1 ? 'disabled' : ''} aria-label="لتحت">↓</button>
    </div>` : ''}
  </div>`;
}

// ---------- الأقسام ----------
let editingCat = null;
function openCat(id = null) {
  editingCat = id;
  const f = $('#catForm');
  f.name.value = id ? menu.categories.find((c) => c.id === id)?.name || '' : '';
  $('#catTitle').textContent = id ? 'تعديل القسم' : 'قسم جديد';
  $('.form-error', f).textContent = '';
  $('#catDlg').showModal(); f.name.focus();
}
$('#catForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, btn = $('button[type=submit]', f), name = f.name.value.trim();
  if (!name) { $('.form-error', f).textContent = 'اكتب اسم القسم.'; return; }
  busy(btn, true, 'جارِ الحفظ...');
  const { error } = await sb.rpc('menu_save_category', { p_cafe: cafe.id, p_id: editingCat, p_name: name });
  busy(btn, false, 'حفظ');
  if (error) { $('.form-error', f).textContent = errText(error); return; }
  $('#catDlg').close(); toast(editingCat ? 'تم تعديل القسم ✓' : 'انضاف القسم ✓');
  await loadMenu();
});
async function quickCat(name) {
  const { error } = await sb.rpc('menu_save_category', { p_cafe: cafe.id, p_id: null, p_name: name });
  if (error) { toast(errText(error), true); return; }
  await loadMenu();
}
async function deleteCat(id) {
  const c = menu.categories.find((x) => x.id === id);
  const n = menu.items.filter((i) => i.category_id === id).length;
  if (!confirm(n ? `بدك تحذف قسم «${c.name}» مع ${n} صنف فيه؟ ما بيرجعوا.` : `بدك تحذف قسم «${c.name}»؟`)) return;
  const { data, error } = await sb.rpc('menu_delete_category', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); return; }
  await removeImages(data);
  toast('انحذف القسم'); await loadMenu();
}

// ---------- الترتيب (أسهم: أسهل على الجوال من السحب) ----------
async function move(kind, id, dir) {
  let list, ids;
  if (kind === 'cat') {
    list = menu.categories;
  } else {
    const cat = menu.items.find((i) => i.id === id).category_id;
    list = menu.items.filter((i) => i.category_id === cat);
  }
  const from = list.findIndex((x) => x.id === id), to = from + dir;
  if (to < 0 || to >= list.length) return;
  ids = list.map((x) => x.id);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  // نعرض الترتيب الجديد فوراً، والقاعدة وراه
  if (kind === 'cat') menu.categories = ids.map((x) => menu.categories.find((c) => c.id === x));
  else {
    const others = menu.items.filter((i) => !ids.includes(i.id));
    menu.items = [...others, ...ids.map((x) => menu.items.find((i) => i.id === x))];
  }
  render();
  $(`[data-move-${kind === 'cat' ? 'cat' : 'item'}="${id}"][data-dir="${dir}"]`)?.focus();
  const { error } = await sb.rpc('menu_reorder', { p_cafe: cafe.id, p_kind: kind, p_ids: ids });
  if (error) { toast(errText(error), true); await loadMenu(); }
}

// ---------- «نفد / متوفر» ----------
async function setAvailable(id, on, input) {
  const it = menu.items.find((i) => i.id === id);
  it.available = on;
  const row = input.closest('.mitem');
  row.classList.toggle('out', !on);
  $('em', row).textContent = on ? 'متوفر' : 'نفد';
  const { error } = await sb.rpc('menu_set_available', { p_cafe: cafe.id, p_id: id, p_on: on });
  if (error) { toast(errText(error), true); it.available = !on; render(); return; }
  toast(on ? `«${it.name}» رجع متوفر` : `«${it.name}» صار «نفد» عند الزبائن`);
  render();
}

// ---------- الأصناف ----------
let editingItem = null, pendingFile = null, removeImg = false;
function openItem(id = null, catId = null) {
  const it = id ? menu.items.find((i) => i.id === id) : null;
  editingItem = it; pendingFile = null; removeImg = false;
  const f = $('#itemForm');
  f.reset();
  f.category.innerHTML = menu.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  f.category.value = String(it ? it.category_id : catId ?? menu.categories[0]?.id);
  f.name.value = it?.name || '';
  f.price.value = it ? String(it.price) : '';
  f.description.value = it?.description || '';
  f.available.checked = it ? it.available : true;
  $('#itemTitle').textContent = it ? 'تعديل الصنف' : 'صنف جديد';
  $('#itemDelete').classList.toggle('hidden', !it);
  $$('.input', f).forEach((i) => i.classList.remove('is-bad'));
  $('.form-error', f).textContent = '';
  previewImg(it?.image_path ? mediaUrl(it.image_path) : '');
  $('#itemDlg').showModal();
  if (!it) f.name.focus();
}
function previewImg(src) {
  $('#imgPreview').innerHTML = src ? `<img src="${esc(src)}" alt="">` : '<span aria-hidden="true">📷</span>';
  $('#imgRemove').classList.toggle('hidden', !src);
}
$('#imgInput').addEventListener('change', (e) => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  if (!/^image\//.test(file.type)) { toast('اختار ملف صورة.', true); return; }
  pendingFile = file; removeImg = false;
  previewImg(URL.createObjectURL(file));
});
$('#imgRemove').addEventListener('click', () => { pendingFile = null; removeImg = true; previewImg(''); });

$('#itemForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('.form-error', f), btn = $('button[type=submit]', f);
  $$('.input', f).forEach((i) => i.classList.remove('is-bad'));
  const bad = (el, msg) => { el.classList.add('is-bad'); err.textContent = msg; el.focus(); };
  const name = f.name.value.trim(), price = parseNumber(f.price.value);
  if (!name) return bad(f.name, 'اكتب اسم الصنف.');
  if (price === null) return bad(f.price, 'اكتب السعر أرقام بس، متل 15000.');
  err.textContent = '';

  busy(btn, true, pendingFile ? 'جارِ رفع الصورة...' : 'جارِ الحفظ...');
  let newPath = null;
  try {
    if (pendingFile) newPath = await uploadImage(cafe.id, pendingFile, 900);
    const old = editingItem?.image_path || '';
    const image_path = newPath ?? (removeImg ? '' : old);
    const item = { category_id: Number(f.category.value), name, description: f.description.value.trim(), price, image_path, available: f.available.checked };
    if (editingItem) item.id = editingItem.id;
    const { error } = await sb.rpc('menu_save_item', { p_cafe: cafe.id, p_item: item });
    if (error) throw new Error(errText(error));
    if (old && old !== image_path) await removeImages([old]);
    $('#itemDlg').close();
    toast(editingItem ? 'تم الحفظ ✓' : `انضاف «${name}» ✓`);
    await loadMenu();
  } catch (ex) {
    if (newPath) await removeImages([newPath]);
    err.textContent = ex.message;
  } finally {
    busy(btn, false, 'حفظ');
  }
});
$('#itemDelete').addEventListener('click', async () => {
  const it = editingItem;
  if (!it || !confirm(`بدك تحذف «${it.name}»؟`)) return;
  const { data, error } = await sb.rpc('menu_delete_item', { p_cafe: cafe.id, p_id: it.id });
  if (error) { $('#itemForm .form-error').textContent = errText(error); return; }
  await removeImages([data]);
  $('#itemDlg').close(); toast('انحذف الصنف'); await loadMenu();
});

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
function renderShare() {
  const url = menuUrl();
  $('#menuLink').value = url;
  $('#openMenu').href = url;
  const cv = $('#qrCanvas'), ctx = cv.getContext('2d');
  drawQr(ctx, qrMatrix(url), 0, 0, cv.width);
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
  ctx.font = `700 ${fs}px "Readex Pro", "IBM Plex Sans Arabic", sans-serif`;
  while (ctx.measureText(cafe.name).width > W - 140 && fs > 40) { fs -= 4; ctx.font = `700 ${fs}px "Readex Pro", "IBM Plex Sans Arabic", sans-serif`; }
  ctx.fillText(cafe.name, W / 2, 190);
  ctx.font = '500 50px "IBM Plex Sans Arabic", sans-serif'; ctx.fillStyle = '#4a5250';
  ctx.fillText('امسح الكود لتشوف المنيو', W / 2, 290);
  drawQr(ctx, qrMatrix(menuUrl()), 150, 360, 900);
  ctx.font = '500 30px "IBM Plex Sans Arabic", sans-serif'; ctx.fillStyle = '#8a8f8b';
  ctx.fillText('PrimeView · برايم فيو', W / 2, 1520);
  return cv;
}
$('#copyLink').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(menuUrl()); toast('انتسخ الرابط ✓'); }
  catch { $('#menuLink').select(); toast('حدّد الرابط وانسخه', true); }
});
$('#downloadQr').addEventListener('click', async () => {
  const cv = await qrCard();
  cv.toBlob((b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = `menu-qr-${cafe.slug}.png`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
});
$('#printQr').addEventListener('click', async () => {
  const src = (await qrCard()).toDataURL('image/png');
  $('#printSheet').innerHTML = Array.from({ length: 4 }, () => `<img src="${src}" alt="">`).join('');
  await Promise.all($$('#printSheet img').map((i) => i.decode().catch(() => {})));
  window.print();
});

// ---------- الأحداث ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t || t.disabled) return;
  const d = t.dataset;
  if (t.id === 'addCat') openCat();
  else if (d.quick) quickCat(d.quick);
  else if (d.editCat) openCat(Number(d.editCat));
  else if (d.delCat) deleteCat(Number(d.delCat));
  else if (d.moveCat) move('cat', Number(d.moveCat), Number(d.dir));
  else if (d.moveItem) move('item', Number(d.moveItem), Number(d.dir));
  else if (d.addItem) openItem(null, Number(d.addItem));
  else if (d.editItem) openItem(Number(d.editItem));
});
document.addEventListener('change', (e) => {
  const id = e.target.dataset?.avail;
  if (id) setAvailable(Number(id), e.target.checked, e.target);
});
bindThemeButton($('#themeBtn'));
registerSW();
start().catch(() => { toast('تعذّر التحميل. تأكد من الإنترنت.', true); });
