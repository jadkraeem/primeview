// =========================================================
// تطبيق PrimeView — أداة «العروض والفعاليات» (من ديلي دوز)
// - إعلان: نص يظهر على الشريط المائل في المنيو.
// - عرض بخصم: نسبة أو مبلغ، على كل المنيو أو قسم (مع استثناء أصناف) أو أصناف تختارها، بفترة اختيارية.
//   السعر بعد الخصم يُحسب في الخادم (pv_0019) ويظهر للزبون وفي نقطة البيع.
// - الفعاليات: تظهر على الشريط حتى يوم موعدها.
// - مظهر الشريط: سرعة ولون وإضاءة وتوهّج، مع معاينة مطابقة للمنيو.
// المالك والمدير والكاشير، وكل تغيير في سجل التتبع.
// =========================================================
import { sb, $, $$, esc, toast, errText, fmtNum, fmtPrice, registerSW } from './core.js';
import { bootTool, openModal, withBusy, confirmDialog } from './kit/kit.js';
import { TAPE_DEFAULT, TAPE_PRESETS, tapeClean, tapeApply } from '../js/tape-style.js';
import { menuVars } from '../js/brand-palette.js';

let cafe = null, root = null, data = null;
const fmtDT = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const fmtDay = (d) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
/** timestamptz ← قيمة datetime-local (بتوقيت الجهاز) */
const toLocalInput = (ts) => { if (!ts) return ''; const d = new Date(ts); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const cafeTapeColor = () => menuVars(cafe.brand_color)['--green'] || '#064e3b';

async function start() {
  const r = await bootTool({ sb, active: 'promo', title: '📢 العروض والفعاليات', module: 'menu', label: 'العروض والفعاليات' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = `<div class="page-head"><h2>العروض والفعاليات</h2>
      <button class="btn btn-add" type="button" data-new-discount>% عرض بخصم</button></div>
    <p class="muted" style="margin-bottom:14px">ما تنشره هنا يظهر فوراً على الشريط المائل في منيو الزبائن، والخصم يظهر على الأسعار.</p>
    <div data-tape></div>
    <form class="panel" data-ad-form novalidate>
      <div class="field"><label for="ad-new">📢 إعلان جديد على الشريط</label>
        <input class="input" id="ad-new" name="title" maxlength="200" placeholder="مثال: عصير طازج كل صباح!"></div>
      <button class="btn btn-add" type="submit">نشر الإعلان</button><p class="form-error" role="alert"></p></form>
    <h3 class="list-title">العروض</h3><div data-offers><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>
    <h3 class="list-title" style="margin-top:22px">🎉 الفعاليات والأمسيات</h3>
    <form class="panel" data-ev-form novalidate>${eventFields()}
      <button class="btn btn-add" type="submit">+ إضافة الفعالية</button><p class="form-error" role="alert"></p></form>
    <div data-events></div>`;
  await load();
}

async function load() {
  const { data: d, error } = await sb.rpc('promo_admin', { p_cafe: cafe.id });
  if (error) { $('[data-offers]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p><button class="btn" type="button" data-retry>إعادة المحاولة</button></div>`; return; }
  data = d;
  if (!$('[data-tape] .tape-panel')) mountTape();
  renderOffers(); renderEvents();
}

// ---------- العروض ----------
const itemName = (id) => data.items.find((x) => x.id === id)?.name;
const names = (ids) => ids.map(itemName).filter(Boolean).join('، ');
const value = (o) => (o.discount_type === 'percent' ? `${fmtNum(o.discount_value)}%` : fmtPrice(o.discount_value));
function target(o) {
  const base = o.scope === 'items' ? `الأصناف: ${names(o.item_ids)}`
    : o.scope === 'category' ? `القسم: ${data.categories.find((c) => c.id === o.category_id)?.name ?? '—'}` : 'كل المنيو';
  return base + (o.except_ids.length ? ` · عدا: ${names(o.except_ids)}` : '');
}
function liveBadge(o) {
  const now = Date.now();
  if (!o.active) return '<span class="badge badge-danger">متوقف</span>';
  if (o.starts_at && new Date(o.starts_at) > now) return `<span class="badge badge-warn">يبدأ ${esc(fmtDT(o.starts_at))}</span>`;
  if (o.ends_at && new Date(o.ends_at) <= now) return '<span class="badge badge-danger">منتهٍ</span>';
  return '<span class="badge badge-ok">فعّال الآن</span>';
}
function renderOffers() {
  $('[data-offers]').innerHTML = data.offers.length ? `<div class="cards">${data.offers.map((o) => `
    <article class="tile" data-offer="${o.id}">
      <header><b>${o.kind === 'ad' ? '📢 إعلان' : `🏷️ خصم ${esc(value(o))}`}</b><span class="row" style="gap:6px">
        ${o.kind === 'discount' && !o.show_ad ? '<span class="badge badge-gold" title="يظهر على الأسعار فقط">🔕 بلا إعلان</span>' : ''}${liveBadge(o)}</span></header>
      <p class="offer-text">${esc(o.title || '—')}</p>
      ${o.description ? `<p class="muted">${esc(o.description)}</p>` : ''}
      ${o.kind === 'discount' ? `<p class="muted">${esc(target(o))}</p>` : ''}
      ${o.ends_at || o.starts_at ? `<p class="muted num" style="font-size:13px">${o.starts_at ? `من ${esc(fmtDT(o.starts_at))} ` : ''}${o.ends_at ? `حتى ${esc(fmtDT(o.ends_at))}` : ''}</p>` : ''}
      <footer>
        <button class="btn btn-sm ${o.active ? 'btn-warn' : 'btn-ok'}" data-toggle type="button">${o.active ? 'إيقاف' : 'تفعيل'}</button>
        <button class="btn btn-sm btn-soft" data-edit type="button">تعديل ✏️</button>
        <button class="btn btn-sm btn-red" data-del type="button">حذف 🗑️</button></footer>
    </article>`).join('')}</div>` : '<div class="state"><h3>لا توجد عروض بعد</h3><p>انشر إعلاناً على الشريط، أو أضف «% عرض بخصم».</p></div>';
}

function adForm(o) {
  const m = openModal('تعديل الإعلان', `<form novalidate>
    <div class="field"><label for="ad-edit">نص الإعلان</label><input class="input" id="ad-edit" name="title" maxlength="200" value="${esc(o.title)}"></div>
    <div class="grid-2">
      <div class="field"><label for="ad-start">يبدأ (اختياري)</label><input class="input" id="ad-start" name="starts_at" type="datetime-local" value="${toLocalInput(o.starts_at)}"></div>
      <div class="field"><label for="ad-end">ينتهي (اختياري)</label><input class="input" id="ad-end" name="ends_at" type="datetime-local" value="${toLocalInput(o.ends_at)}"></div></div>
    <p class="form-error" role="alert"></p><button class="btn btn-add" type="submit">💾 حفظ</button></form>`);
  const f = $('form', m.body);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]'); withBusy(btn, true);
    const { error } = await sb.rpc('offer_save', { p_cafe: cafe.id, p_id: o.id, p_offer: { ...o, title: f.title.value, starts_at: iso(f.starts_at.value), ends_at: iso(f.ends_at.value) } });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    m.close(); toast('حُفظ الإعلان ✓'); await load(); mountTape.refresh?.();
  });
}
const iso = (v) => (v ? new Date(v).toISOString() : null);

function discountForm(o = null) {
  const { categories: cats, items } = data;
  if (!items.length) { toast('أضف أصنافاً إلى المنيو أولاً.', true); return; }
  let scope = o?.scope || 'all';
  const firstCat = o?.category_id ?? cats[0]?.id;
  const inScope = (sc, catId) => items.filter((i) => sc === 'all' || (sc === 'category' && i.category_id === catId)).map((i) => i.id);
  // sel: في «أصناف» = المختارة؛ في «قسم» و«كل المنيو» = المشمولة (والباقي مستثنى)
  let sel = new Set(scope === 'items' ? o.item_ids : inScope(scope, firstCat).filter((id) => !(o?.except_ids || []).includes(id)));
  const m = openModal(o ? 'تعديل العرض' : '% عرض بخصم جديد', `<form novalidate>
      <label class="switch-row"><input type="checkbox" name="show_ad" ${o?.show_ad === false ? '' : 'checked'}>
        <span><b>📢 اعرضه على شريط العروض</b><small class="muted" data-ad-hint></small></span></label>
      <div class="field"><label for="of-title">عنوان العرض <span class="muted" data-title-opt></span></label>
        <input class="input" id="of-title" name="title" maxlength="200" value="${esc(o?.title ?? '')}" placeholder="مثال: خصم 20% على الحلويات"></div>
      <div class="field"><label for="of-desc">وصف (اختياري)</label><input class="input" id="of-desc" name="description" maxlength="300" value="${esc(o?.description ?? '')}"></div>
      <div class="grid-2">
        <div class="field"><label for="of-type">نوع الخصم</label><select class="input" id="of-type" name="discount_type">
          <option value="percent" ${o?.discount_type !== 'fixed' ? 'selected' : ''}>نسبة %</option>
          <option value="fixed" ${o?.discount_type === 'fixed' ? 'selected' : ''}>مبلغ ثابت (ل.س)</option></select></div>
        <div class="field"><label for="of-val">القيمة</label><input class="input num" id="of-val" name="discount_value" inputmode="numeric" dir="ltr" value="${o ? o.discount_value : ''}"></div>
      </div>
      <div class="field"><label>يُطبَّق على</label>
        <div class="seg seg-wide" data-scope-seg><button type="button" data-scope="all">كل المنيو</button><button type="button" data-scope="category">قسم</button><button type="button" data-scope="items">أصناف أختارها</button></div></div>
      <div class="field" data-cat-field><label for="of-cat">القسم</label>
        <select class="input" id="of-cat" name="category_id">${cats.map((c) => `<option value="${c.id}" ${firstCat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field">
        <div class="row" style="justify-content:space-between;margin-bottom:6px"><label style="margin:0" data-pick-title></label><span class="muted num" data-picked></span></div>
        <div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:nowrap">
          <input class="input" type="search" data-pick-search placeholder="🔍 ابحث عن صنف…" style="flex:1;min-width:0">
          <button class="btn btn-sm" type="button" data-pick-all>تحديد الكل</button><button class="btn btn-sm btn-ghost" type="button" data-pick-none>إلغاء الكل</button></div>
        <div class="items-pick" data-pick></div>
        <p class="muted" style="font-size:12px;margin-top:6px" data-pick-hint></p></div>
      <div class="grid-2">
        <div class="field"><label for="of-start">يبدأ (اختياري)</label><input class="input" id="of-start" name="starts_at" type="datetime-local" value="${toLocalInput(o?.starts_at)}"></div>
        <div class="field"><label for="of-end">ينتهي (اختياري)</label><input class="input" id="of-end" name="ends_at" type="datetime-local" value="${toLocalInput(o?.ends_at)}"></div></div>
      <label class="check" style="margin-bottom:12px"><input type="checkbox" name="active" ${o?.active === false ? '' : 'checked'}> العرض مفعّل</label>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="submit">💾 حفظ</button>
    </form>`, { wide: true });
  const f = $('form', m.body), err = $('.form-error', f);
  const catId = () => Number(f.category_id.value);
  let q = '';
  function paintPick() {
    const groups = cats.filter((c) => scope !== 'category' || c.id === catId())
      .map((c) => ({ c, list: items.filter((i) => i.category_id === c.id) })).filter((g) => g.list.length);
    $('[data-pick]', f).innerHTML = groups.map(({ c, list }) => {
      const shown = list.filter((i) => !q || i.name.includes(q));
      if (!shown.length) return '';
      const on = list.filter((i) => sel.has(i.id)).length;
      return `<div class="pick-group"><label class="check pick-head"><input type="checkbox" data-group="${c.id}" ${on === list.length ? 'checked' : ''}>
          <b>${esc(c.name)}</b> <span class="muted num">(${fmtNum(on)}/${fmtNum(list.length)})</span></label>
        ${shown.map((i) => `<label class="check"><input type="checkbox" data-item="${i.id}" ${sel.has(i.id) ? 'checked' : ''}> ${esc(i.name)} <span class="muted num" style="font-size:12px">${esc(fmtNum(i.price))}</span></label>`).join('')}</div>`;
    }).join('') || '<p class="muted">لا يوجد صنف بهذا الاسم.</p>';
    $$('[data-group]', f).forEach((x) => {
      const list = items.filter((i) => i.category_id === Number(x.dataset.group)), on = list.filter((i) => sel.has(i.id)).length;
      x.indeterminate = on > 0 && on < list.length;
    });
    $('[data-pick-title]', f).textContent = scope === 'items' ? 'الأصناف المختارة' : 'الأصناف المشمولة بالخصم';
    $('[data-picked]', f).textContent = scope === 'items' ? `(${fmtNum(sel.size)})` : `(${fmtNum(sel.size)} من ${fmtNum(inScope(scope, catId()).length)})`;
    $('[data-pick-hint]', f).textContent = scope === 'items' ? 'علّم الأصناف التي عليها الخصم، أو علّم قسماً كاملاً من عنوانه.'
      : 'كل الأصناف معلّمة. أزل العلامة عن أي صنف تريد استثناءه من الخصم.';
  }
  function paintScope() {
    $$('[data-scope]', f).forEach((b) => b.classList.toggle('on', b.dataset.scope === scope));
    $('[data-cat-field]', f).classList.toggle('hidden', scope !== 'category');
    paintPick();
  }
  function paintAd() {
    const ad = f.show_ad.checked;
    $('[data-ad-hint]', f).textContent = ad ? ' يظهر العنوان على الشريط، والخصم على الأسعار.' : ' يظهر الخصم على أسعار المنيو فقط، دون إعلان على الشريط.';
    $('[data-title-opt]', f).textContent = ad ? '' : '(اختياري)';
  }
  const resetSel = () => { sel = new Set(scope === 'items' ? [] : inScope(scope, catId())); };
  f.addEventListener('click', (e) => {
    const sc = e.target.closest('[data-scope]');
    if (sc && sc.dataset.scope !== scope) { scope = sc.dataset.scope; resetSel(); paintScope(); return; }
    const visible = () => $$('[data-item]', f).map((x) => Number(x.dataset.item));
    if (e.target.closest('[data-pick-all]')) { visible().forEach((id) => sel.add(id)); paintPick(); }
    if (e.target.closest('[data-pick-none]')) { visible().forEach((id) => sel.delete(id)); paintPick(); }
  });
  f.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.item) { if (t.checked) sel.add(Number(t.dataset.item)); else sel.delete(Number(t.dataset.item)); paintPick(); }
    else if (t.dataset.group) { items.filter((i) => i.category_id === Number(t.dataset.group)).forEach((i) => (t.checked ? sel.add(i.id) : sel.delete(i.id))); paintPick(); }
    else if (t.name === 'category_id') { resetSel(); paintPick(); }
    else if (t.name === 'show_ad') paintAd();
  });
  $('[data-pick-search]', f).addEventListener('input', (e) => { q = e.target.value.trim(); paintPick(); });
  paintScope(); paintAd();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = Number(String(f.discount_value.value).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,،\s]/g, ''));
    const ids = [...sel];
    const except = scope === 'items' ? [] : inScope(scope, catId()).filter((id) => !sel.has(id));
    const row = {
      kind: 'discount', title: f.title.value.trim(), description: f.description.value.trim(),
      discount_type: f.discount_type.value, discount_value: val, scope,
      category_id: scope === 'category' ? catId() : null, item_ids: scope === 'items' ? ids : [], except_ids: except,
      show_ad: f.show_ad.checked, starts_at: iso(f.starts_at.value), ends_at: iso(f.ends_at.value), active: f.active.checked,
    };
    if (!Number.isInteger(val) || val <= 0) { err.textContent = 'اكتب قيمة الخصم (رقم أكبر من صفر).'; f.discount_value.focus(); return; }
    if (row.discount_type === 'percent' && val > 100) { err.textContent = 'النسبة لا تتجاوز 100%.'; return; }
    if (row.starts_at && row.ends_at && row.ends_at <= row.starts_at) { err.textContent = 'تاريخ النهاية يجب أن يكون بعد البداية.'; return; }
    if (!sel.size) { err.textContent = 'اختر صنفاً واحداً على الأقل.'; return; }
    if (!row.title) {
      if (row.show_ad) { err.textContent = 'اكتب عنوان العرض (هو ما يظهر على الشريط).'; f.title.focus(); return; }
      const where = scope === 'items' ? (ids.length === 1 ? names(ids) : `${fmtNum(ids.length)} أصناف`)
        : scope === 'category' ? cats.find((c) => c.id === catId())?.name : 'كل المنيو';
      row.title = `خصم ${value(row)} على ${where}`.slice(0, 200);
    }
    const btn = f.querySelector('[type=submit]'); withBusy(btn, true);
    const { error } = await sb.rpc('offer_save', { p_cafe: cafe.id, p_id: o?.id ?? null, p_offer: row });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    m.close(); toast(row.show_ad ? 'حُفظ العرض وظهر على المنيو ✓' : 'حُفظ الخصم (دون إعلان) ✓'); await load(); mountTape.refresh?.();
  });
}

// ---------- الفعاليات ----------
function eventFields(ev) {
  return `<div class="field"><label for="ev-title${ev ? '-e' : ''}">اسم الفعالية</label><input class="input" id="ev-title${ev ? '-e' : ''}" name="title" maxlength="80" value="${esc(ev?.title ?? '')}" placeholder="مثال: سهرة طرب وعود"></div>
    <div class="grid-2"><div class="field"><label for="ev-desc${ev ? '-e' : ''}">الوصف أو التوقيت</label><input class="input" id="ev-desc${ev ? '-e' : ''}" name="description" maxlength="300" value="${esc(ev?.description ?? '')}" placeholder="مثال: 9:00 مساءً"></div>
    <div class="field"><label for="ev-day${ev ? '-e' : ''}">تاريخ الفعالية (اختياري)</label><input class="input" id="ev-day${ev ? '-e' : ''}" name="day" type="date" value="${esc(ev?.day ?? '')}"></div></div>`;
}
function renderEvents() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus' }).format(new Date());
  $('[data-events]').innerHTML = data.events.length ? `<div class="cards">${data.events.map((ev) => {
    const past = ev.day && ev.day < today;
    return `<article class="tile" data-event="${ev.id}">
      <header><b>🎉 ${esc(ev.title)}</b><span class="badge ${!ev.active ? 'badge-danger' : past ? '' : 'badge-ok'}">${!ev.active ? 'متوقفة' : past ? 'انتهت' : 'ظاهرة'}</span></header>
      <p class="offer-text" style="font-size:15px">${esc(ev.description || '—')}</p>
      ${ev.day ? `<p class="muted">${esc(fmtDay(ev.day))}</p>` : ''}
      <footer><button class="btn btn-sm ${ev.active ? 'btn-warn' : 'btn-ok'}" data-ev-toggle type="button">${ev.active ? 'إيقاف' : 'إظهار'}</button>
        <button class="btn btn-sm btn-soft" data-ev-edit type="button">تعديل ✏️</button>
        <button class="btn btn-sm btn-red" data-ev-del type="button">حذف 🗑️</button></footer>
    </article>`;
  }).join('')}</div>` : '<div class="state"><h3>لا توجد فعاليات</h3><p>تظهر الفعالية على الشريط حتى يوم موعدها، ثم تختفي وحدها.</p></div>';
}
async function saveEvent(f, id) {
  const err = $('.form-error', f);
  if (!f.title.value.trim()) { err.textContent = 'اكتب اسم الفعالية.'; f.title.focus(); return false; }
  const btn = f.querySelector('[type=submit]'); withBusy(btn, true);
  const { error } = await sb.rpc('event_save', { p_cafe: cafe.id, p_id: id, p_title: f.title.value, p_description: f.description.value, p_day: f.day.value || null });
  withBusy(btn, false);
  if (error) { err.textContent = errText(error); return false; }
  err.textContent = '';
  return true;
}

// ---------- مظهر الشريط ----------
function mountTape() {
  let state = tapeClean(data.style);
  const range = (key, label, min, max) => `<div class="field"><label for="tp-${key}">${label} <b class="num" data-v="${key}"></b></label>
    <input id="tp-${key}" type="range" min="${min}" max="${max}" step="1" data-k="${key}" style="width:100%"></div>`;
  const host = $('[data-tape]');
  host.innerHTML = `<div class="card section tape-panel" style="margin-bottom:16px">
    <h3 style="font-size:17px;margin-bottom:4px">🎨 مظهر الشريط في المنيو</h3>
    <p class="muted" style="font-size:13px;margin-bottom:10px">العروض والفعاليات تظهر داخل هذا الشريط. غيّر شكله ثم اضغط «حفظ ونشر».</p>
    <div class="tp-prev" aria-hidden="true"><div class="tp-tape"><div class="tp-track"></div></div></div>
    <div class="tp-grid">${range('tape_speed', 'السرعة', 1, 10)}${range('tape_bright', 'الإضاءة', -30, 30)}${range('tape_glow', 'التوهّج', 0, 100)}</div>
    <div class="tp-colors" role="group" aria-label="لون الشريط">
      <button type="button" class="tp-sw" data-c="" title="لون المقهى" aria-label="لون المقهى"></button>
      ${TAPE_PRESETS.map(([n, c]) => `<button type="button" class="tp-sw" data-c="${c}" title="${esc(n)}" aria-label="${esc(n)}"></button>`).join('')}
      <label class="tp-custom">لون خاص <input type="color" data-custom></label></div>
    <div class="row" style="margin-top:12px"><button type="button" class="btn btn-add" data-tape-save>حفظ ونشر</button>
      <button type="button" class="btn btn-ghost" data-tape-reset>الافتراضي</button></div></div>`;
  const tape = $('.tp-tape', host), track = $('.tp-track', host);
  const words = () => {
    const live = data.offers.filter((o) => o.active && o.show_ad && o.title).map((o) => o.title).concat(data.events.filter((e) => e.active).map((e) => e.title));
    return live.length ? live.slice(0, 6) : [cafe.name, 'عرض اليوم', 'فعالية الخميس'];
  };
  const fill = () => { const w = words(); track.innerHTML = [...w, ...w, ...w, ...w].map((t) => `<span>${esc(t)}</span>`).join(''); };
  $$('.tp-sw', host).forEach((b) => { b.style.background = b.dataset.c || cafeTapeColor(); });
  function draw() {
    state = tapeClean(state);
    $$('[data-k]', host).forEach((i) => { i.value = state[i.dataset.k]; });
    $('[data-v="tape_speed"]', host).textContent = `${state.tape_speed} / 10`;
    $('[data-v="tape_bright"]', host).textContent = `${state.tape_bright > 0 ? '+' : ''}${state.tape_bright}`;
    $('[data-v="tape_glow"]', host).textContent = `${state.tape_glow}%`;
    $$('.tp-sw', host).forEach((b) => { const on = (b.dataset.c || null) === state.tape_color; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $('[data-custom]', host).value = state.tape_color || cafeTapeColor();
    tapeApply(tape, track, state, cafeTapeColor());
  }
  host.addEventListener('input', (e) => {
    if (e.target.dataset.k) state = { ...state, [e.target.dataset.k]: Number(e.target.value) };
    else if (e.target.matches('[data-custom]')) state = { ...state, tape_color: e.target.value };
    else return;
    draw();
  });
  host.addEventListener('click', async (e) => {
    const sw = e.target.closest('.tp-sw');
    if (sw) { state = { ...state, tape_color: sw.dataset.c || null }; draw(); return; }
    if (e.target.closest('[data-tape-reset]')) { state = { ...TAPE_DEFAULT }; draw(); toast('عاد الافتراضي في المعاينة. اضغط «حفظ ونشر».'); return; }
    const save = e.target.closest('[data-tape-save]');
    if (!save) return;
    withBusy(save, true);
    const { error } = await sb.rpc('tape_style_save', { p_cafe: cafe.id, p_style: state });
    withBusy(save, false);
    if (error) toast(errText(error), true); else toast('حُفظ وظهر على المنيو ✓');
  });
  fill(); draw();
  document.fonts?.ready.then(draw);
  mountTape.refresh = () => { fill(); draw(); };
}

// ---------- الأحداث ----------
document.addEventListener('submit', async (e) => {
  if (!root?.contains(e.target)) return;
  const f = e.target;
  if (f.matches('[data-ad-form]')) {
    e.preventDefault();
    const err = $('.form-error', f), title = f.title.value.trim();
    if (!title) { err.textContent = 'اكتب نص الإعلان.'; f.title.focus(); return; }
    const btn = f.querySelector('[type=submit]'); withBusy(btn, true);
    const { error } = await sb.rpc('offer_save', { p_cafe: cafe.id, p_id: null, p_offer: { kind: 'ad', title } });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    err.textContent = ''; f.reset(); toast('ظهر الإعلان على المنيو ✓'); await load(); mountTape.refresh?.();
  } else if (f.matches('[data-ev-form]')) {
    e.preventDefault();
    if (await saveEvent(f, null)) { f.reset(); toast('أُضيفت الفعالية ✓'); await load(); mountTape.refresh?.(); }
  }
});
document.addEventListener('click', async (e) => {
  if (!root?.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.retry !== undefined) { load(); return; }
  if (b.dataset.newDiscount !== undefined) { if (data) discountForm(); return; }
  const card = b.closest('[data-offer]'), evCard = b.closest('[data-event]');
  if (card) {
    const o = data.offers.find((x) => x.id === Number(card.dataset.offer));
    if (b.dataset.edit !== undefined) { if (o.kind === 'ad') adForm(o); else discountForm(o); return; }
    let action = null;
    if (b.dataset.toggle !== undefined) action = o.active ? 'off' : 'on';
    else if (b.dataset.del !== undefined) {
      if (!await confirmDialog(`حذف العرض «${o.title}»؟`, 'حذف 🗑️')) return;
      action = 'remove';
    }
    if (!action) return;
    withBusy(b, true);
    const { error } = await sb.rpc('offer_set', { p_cafe: cafe.id, p_id: o.id, p_action: action });
    withBusy(b, false);
    if (error) { toast(errText(error), true); return; }
    toast(action === 'remove' ? 'حُذف العرض' : action === 'on' ? 'فُعّل العرض ✓' : 'أُوقف العرض');
    await load(); mountTape.refresh?.();
  } else if (evCard) {
    const ev = data.events.find((x) => x.id === Number(evCard.dataset.event));
    if (b.dataset.evEdit !== undefined) {
      const m = openModal('تعديل الفعالية', `<form novalidate>${eventFields(ev)}<p class="form-error" role="alert"></p><button class="btn btn-add" type="submit">💾 حفظ</button></form>`);
      const f = $('form', m.body);
      f.addEventListener('submit', async (ev2) => { ev2.preventDefault(); if (await saveEvent(f, ev.id)) { m.close(); toast('حُفظت الفعالية ✓'); await load(); mountTape.refresh?.(); } });
      return;
    }
    let action = null;
    if (b.dataset.evToggle !== undefined) action = ev.active ? 'off' : 'on';
    else if (b.dataset.evDel !== undefined) {
      if (!await confirmDialog(`حذف الفعالية «${ev.title}»؟`, 'حذف 🗑️')) return;
      action = 'remove';
    }
    if (!action) return;
    withBusy(b, true);
    const { error } = await sb.rpc('event_set', { p_cafe: cafe.id, p_id: ev.id, p_action: action });
    withBusy(b, false);
    if (error) { toast(errText(error), true); return; }
    await load(); mountTape.refresh?.();
  }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
