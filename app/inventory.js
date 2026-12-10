// =========================================================
// تطبيق PrimeView — أداة «المخزون» بتصميم ديلي دوز
// المواد ورصيدها، الشراء والهدر، وصفة كل صنف (والخصم التلقائي عند البيع)، الجرد، سجل الحركات، وتقرير الكلفة والربح.
// الحسابات والصلاحيات بالقاعدة (pv_0008)؛ هون الواجهة بس.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber, registerSW } from './core.js';
import { bootTool, openModal, confirmDialog, withBusy } from './kit/kit.js';
import { fmtTime } from './kit/orders-kit.js';
import { onCafeChanges } from './kit/pay-kit.js';

let cafe = null, root = null, data = null, tab = 'materials', q = '', range = 'week';
const boss = () => ['owner', 'manager'].includes(data?.role);
const UNITS = {
  g: { small: 'غ', big: 'كغ', name: 'غرام', bigName: 'كيلو', f: 1000 },
  ml: { small: 'مل', big: 'لتر', name: 'مل', bigName: 'لتر', f: 1000 },
  pc: { small: 'قطعة', big: null, name: 'قطعة', bigName: null, f: 1 },
};
const KIND = { purchase: ['شراء', 'badge-ok'], sale: ['بيع', 'badge-gold'], cancel: ['إلغاء طلب', 'badge'], waste: ['هدر', 'badge-danger'], count: ['جرد', 'badge-warn'] };
const WASTE_WHY = ['انسكب', 'تلف', 'انتهت صلاحيته', 'تجربة وصفة'];
const fmtDec = (n, d = 2) => new Intl.NumberFormat('ar-SY-u-nu-latn', { maximumFractionDigits: d }).format(n);
/** الكمية بوحدة مقروءة: 1,250 غ ← 1.25 كغ */
function fmtQty(n, unit) {
  const u = UNITS[unit], v = Number(n);
  if (u.big && Math.abs(v) >= u.f) return `${fmtDec(v / u.f)} ${u.big}`;
  return `${fmtDec(v)} ${u.small}`;
}
/** كلفة الوحدة الكبيرة (للكيلو/للتر/للقطعة) */
const unitCost = (m) => `${fmtPrice(Math.round(Number(m.cost) * UNITS[m.unit].f))} / ${UNITS[m.unit].big || UNITS[m.unit].small}`;
/** رقم بفواصل عشرية (يقبل الأرقام العربية و«٫») */
function parseQty(v) {
  const s = String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٫]/g, '.').replace(/[,،٬\s]/g, '');
  return /^\d{1,9}(\.\d{1,3})?$/.test(s) ? Number(s) : null;
}
const round3 = (n) => Math.round(n * 1000) / 1000;
/** حقل كمية مع اختيار الوحدة (غ/كغ، مل/لتر) */
const qtyField = (id, label, unit, big = true) => `<div class="field"><label for="${id}">${label}</label>
  <div class="link-row"><input class="input num" id="${id}" inputmode="decimal" dir="ltr">
  ${UNITS[unit].big ? `<select class="input" data-mult="${id}" style="width:auto"><option value="${UNITS[unit].f}" ${big ? 'selected' : ''}>${UNITS[unit].bigName}</option><option value="1" ${big ? '' : 'selected'}>${UNITS[unit].name}</option></select>` : `<span class="muted" style="align-self:center">${UNITS[unit].name}</span>`}</div></div>`;
function readQty(box, id) {
  const v = parseQty(box.querySelector(`#${id}`).value);
  if (v === null) return null;
  const mult = Number(box.querySelector(`[data-mult="${id}"]`)?.value || 1);
  return round3(v * mult);
}
const matById = (id) => data.materials.find((m) => m.id === id);
const status = (m) => (m.stock <= 0 ? ['نفد', 'badge-danger'] : Number(m.stock) <= Number(m.min) ? ['قارب على النفاد', 'badge-warn'] : ['جيد', 'badge-ok']);

async function start() {
  const r = await bootTool({ sb, active: 'inventory', title: '📦 المخزون', module: 'inventory', label: 'المخزون والجرد' });
  if (!r) return;
  ({ cafe, root } = r);
  $('#top-actions').innerHTML = '<span class="conn" id="conn" title="التحديث اللحظي"></span>';
  root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';
  await load();
  onCafeChanges(cafe.id, () => { if (!document.querySelector('.modal') && tab !== 'count') load(); }, { onConn: (s) => { const c = $('#conn'); if (c) c.className = `conn ${s}`; } });
}

let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  try {
    const { data: d, error } = await sb.rpc('inv_admin', { p_cafe: cafe.id });
    if (error) throw error;
    data = d; render();
  } catch (e) {
    if (!data) root.innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(e))}</p></div>`;
    else toast(errText(e), true);
  } finally { loading = false; }
}

const TABS = [['materials', '📦 المواد'], ['recipes', '🧾 الوصفات', true], ['count', '📋 الجرد', true], ['moves', '🔄 الحركات'], ['report', '📊 الكلفة والربح', true]];
function render() {
  const tabs = TABS.filter(([, , b]) => !b || boss());
  if (!tabs.some(([k]) => k === tab)) tab = 'materials';
  const low = data.materials.filter((m) => Number(m.stock) <= Number(m.min));
  const canBuy = data.role !== 'kitchen';
  root.innerHTML = `<div class="page-head"><h2>المخزون</h2>
      <div class="row">
        ${boss() ? '<button class="btn btn-add" type="button" data-new-mat>+ مادة</button>' : ''}
        ${canBuy ? '<button class="btn" type="button" data-buy>🛒 شراء</button>' : ''}
        <button class="btn" type="button" data-waste>🗑️ هدر</button>
      </div></div>
    ${low.length ? `<p class="note">⚠️ ${fmtNum(low.length)} ${low.length === 1 ? 'مادة' : 'مواد'} نفدت أو قاربت على النفاد: ${low.slice(0, 6).map((m) => esc(m.name)).join('، ')}${low.length > 6 ? '…' : ''}</p>` : ''}
    <div class="filters" role="tablist">${tabs.map(([k, l]) => `<button class="btn btn-sm${tab === k ? ' on' : ''}" type="button" role="tab" aria-selected="${tab === k}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div data-body></div>`;
  ({ materials: renderMaterials, recipes: renderRecipes, count: renderCount, moves: renderMoves, report: renderReport })[tab]();
}

// ---------- المواد ----------
function renderMaterials() {
  const list = data.materials.filter((m) => !q || m.name.toLowerCase().includes(q));
  if (!data.materials.length) {
    $('[data-body]').innerHTML = `<div class="state"><div style="font-size:40px">📦</div><h3>لا توجد مواد بعد</h3>
      <p>${boss() ? 'أضف المواد التي تستخدمها (بن، حليب، سكر، أكواب…)، ثم سجّل الشراء وأضف وصفة لكل صنف، فيُخصم المخزون تلقائياً مع كل بيع.' : 'لم يُضف صاحب المقهى مواد بعد.'}</p>
      ${boss() ? '<button class="btn btn-add" type="button" data-new-mat>+ أول مادة</button>' : ''}</div>`;
    return;
  }
  $('[data-body]').innerHTML = `<input class="input" type="search" data-q placeholder="ابحث عن مادة…" aria-label="ابحث عن مادة" value="${esc(q)}" style="margin-bottom:12px;max-width:320px">
    <div class="table-wrap"><table class="data"><thead><tr><th>المادة</th><th>الرصيد</th><th>حد التنبيه</th><th>الحالة</th>${boss() ? '<th>الكلفة</th>' : ''}<th></th></tr></thead><tbody>
    ${list.map((m) => { const [sl, sc] = status(m); return `<tr data-mat="${m.id}"><td class="wrap"><b>${esc(m.name)}</b>${m.used_in ? `<br><small class="muted">في ${fmtNum(m.used_in)} ${m.used_in === 1 ? 'صنف' : 'أصناف'}</small>` : ''}</td>
      <td class="num"><b>${esc(fmtQty(m.stock, m.unit))}</b></td><td class="num muted">${esc(fmtQty(m.min, m.unit))}</td>
      <td><span class="badge ${sc}">${sl}</span></td>${boss() ? `<td class="num">${Number(m.cost) ? esc(unitCost(m)) : '<span class="muted">—</span>'}</td>` : ''}
      <td><div class="row" style="gap:4px;flex-wrap:nowrap">${data.role !== 'kitchen' ? '<button class="btn btn-sm" type="button" data-buy>🛒</button>' : ''}
        <button class="btn btn-sm" type="button" data-waste aria-label="هدر">🗑️</button>
        ${boss() ? '<button class="btn btn-sm" type="button" data-edit-mat aria-label="تعديل">✏️</button><button class="btn btn-sm btn-ghost" type="button" data-del-mat aria-label="حذف">✕</button>' : ''}</div></td></tr>`; }).join('')}
    </tbody></table></div>
    ${list.length ? '' : '<p class="muted" style="margin-top:10px">لا توجد مادة بهذا الاسم.</p>'}`;
}

function editMaterial(id) {
  const m = id ? matById(id) : null;
  let unit = m?.unit || 'g';
  const md = openModal(m ? `تعديل ${m.name}` : '+ مادة جديدة', `<form novalidate>
    <div class="field"><label for="mt-name">الاسم</label><input class="input" id="mt-name" maxlength="60" value="${esc(m?.name || '')}" placeholder="مثلاً: بن عربي، حليب، أكواب 8oz"></div>
    <div class="field"><label>الوحدة</label><div class="seg seg-wide" data-units>${Object.entries(UNITS).map(([k, u]) => `<button type="button" data-u="${k}" class="${k === unit ? 'on' : ''}">${u.name}${u.big ? ` / ${u.bigName}` : ''}</button>`).join('')}</div></div>
    <div data-min></div>
    <p class="muted" style="font-size:13px;margin-bottom:10px">تصلك ملاحظة عندما ينخفض الرصيد إلى هذا الحد. سجّل الرصيد الأول من «شراء» أو من «الجرد».</p>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit" style="width:100%">💾 حفظ</button></form>`);
  const paintMin = () => {
    md.body.querySelector('[data-min]').innerHTML = qtyField('mt-min', 'حد التنبيه', unit, unit !== 'pc');
    if (m && m.unit === unit) {
      const big = UNITS[unit].big && Number(m.min) >= UNITS[unit].f;
      md.body.querySelector('#mt-min').value = big ? fmtDec(m.min / UNITS[unit].f, 3) : fmtDec(m.min, 3);
      const sel = md.body.querySelector('[data-mult="mt-min"]'); if (sel) sel.value = big ? UNITS[unit].f : 1;
    }
  };
  paintMin();
  md.body.querySelector('[data-units]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-u]'); if (!b) return;
    unit = b.dataset.u; md.body.querySelectorAll('[data-u]').forEach((x) => x.classList.toggle('on', x === b)); paintMin();
  });
  const f = md.body.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = f.querySelector('#mt-name').value.trim(), err = $('.form-error', f);
    const min = f.querySelector('#mt-min').value.trim() ? readQty(f, 'mt-min') : 0;
    if (!name) { err.textContent = 'اكتب اسم المادة.'; return; }
    if (min === null) { err.textContent = 'حد التنبيه يجب أن يكون رقماً (مثلاً 1.5).'; return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('inv_save_material', { p_cafe: cafe.id, p_id: id || null, p_name: name, p_unit: unit, p_min: min });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    md.close(); toast('حُفظت المادة ✓'); load();
  });
}

async function delMaterial(id) {
  const m = matById(id);
  if (!await confirmDialog(`حذف «${m.name}»؟ ستُحذف من كل الوصفات، وتبقى حركاتها القديمة في السجل.`, 'حذف')) return;
  const { error } = await sb.rpc('inv_delete_material', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); return; }
  toast('حُذفت المادة'); load();
}

const matSelect = (id, sel) => `<div class="field"><label for="${id}">المادة</label><select class="input" id="${id}">
  ${data.materials.map((m) => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)} (${esc(fmtQty(m.stock, m.unit))})</option>`).join('')}</select></div>`;

function buy(id) {
  if (!data.materials.length) { toast('أضف مادة أولاً.', true); return; }
  let mid = id || data.materials[0].id;
  const acc = !!cafe.modules?.accounting;
  const md = openModal('🛒 شراء', `<form novalidate>
    ${matSelect('by-mat', mid)}
    <div data-qty></div>
    <div class="field"><label for="by-total">السعر الكلي الذي دفعته</label><input class="input num" id="by-total" inputmode="numeric" dir="ltr" placeholder="مثلاً 200,000"></div>
    <p class="muted" data-unit-price style="font-size:13px;margin:-4px 0 10px"></p>
    <div class="field"><label for="by-note">ملاحظة (اختياري)</label><input class="input" id="by-note" maxlength="200" placeholder="مثلاً: من المحمصة"></div>
    ${acc ? `<label class="switch-row"><input type="checkbox" data-exp checked><span><b>تسجيلها مصروفاً «مواد أولية»</b><small class="muted">تظهر في المصاريف والتقارير.</small></span></label>
    <label class="switch-row" data-drawer-row><input type="checkbox" data-drawer><span><b>دُفعت من درج النقد</b><small class="muted">تُخصم من حساب الوردية المفتوحة.</small></span></label>` : ''}
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit" style="width:100%">💾 تسجيل الشراء</button></form>`);
  const f = md.body.querySelector('form');
  const paint = () => {
    const m = matById(mid);
    md.body.querySelector('[data-qty]').innerHTML = qtyField('by-qty', 'الكمية', m.unit, m.unit !== 'pc');
    price();
  };
  const price = () => {
    const m = matById(mid), qty = readQty(f, 'by-qty'), total = parseNumber(f.querySelector('#by-total').value);
    md.body.querySelector('[data-unit-price]').textContent = qty && total ? `أي ${fmtPrice(Math.round((total / qty) * UNITS[m.unit].f))} لكل ${UNITS[m.unit].bigName || 'قطعة'}` : '';
  };
  paint();
  f.addEventListener('input', price); f.addEventListener('change', (e) => { if (e.target.id === 'by-mat') { mid = Number(e.target.value); paint(); } else price(); });
  f.querySelector('[data-exp]')?.addEventListener('change', (e) => { md.body.querySelector('[data-drawer-row]').classList.toggle('hidden', !e.target.checked); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const qty = readQty(f, 'by-qty'), total = parseNumber(f.querySelector('#by-total').value), err = $('.form-error', f);
    if (!qty) { err.textContent = 'اكتب الكمية (مثلاً 2.5).'; return; }
    if (total === null) { err.textContent = 'اكتب السعر الكلي (0 إذا كانت مجانية).'; return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('inv_purchase', { p_cafe: cafe.id, p_material: mid, p_qty: qty, p_total: total,
      p_as_expense: !!f.querySelector('[data-exp]')?.checked, p_from_drawer: !!f.querySelector('[data-drawer]')?.checked, p_note: f.querySelector('#by-note').value.trim() });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    md.close(); toast(`سُجّل الشراء ✓ ${matById(mid).name}`); load();
  });
}

function waste(id) {
  if (!data.materials.length) { toast('لا توجد مواد بعد.', true); return; }
  let mid = id || data.materials[0].id;
  const md = openModal('🗑️ هدر أو تالف', `<form novalidate>
    ${matSelect('ws-mat', mid)}
    <div data-qty></div>
    <div class="field"><label for="ws-why">السبب</label><input class="input" id="ws-why" maxlength="200" placeholder="اختر أو اكتب">
      <div class="chips" style="justify-content:flex-start">${WASTE_WHY.map((w) => `<button class="btn btn-sm" type="button" data-why="${esc(w)}">${esc(w)}</button>`).join('')}</div></div>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-red" type="submit" style="width:100%">تسجيل الهدر</button></form>`);
  const f = md.body.querySelector('form');
  const paint = () => { const m = matById(mid); md.body.querySelector('[data-qty]').innerHTML = qtyField('ws-qty', 'الكمية', m.unit, false); };
  paint();
  f.addEventListener('change', (e) => { if (e.target.id === 'ws-mat') { mid = Number(e.target.value); paint(); } });
  md.body.addEventListener('click', (e) => { const b = e.target.closest('[data-why]'); if (b) { f.querySelector('#ws-why').value = b.dataset.why; md.body.querySelectorAll('[data-why]').forEach((x) => x.classList.toggle('btn-gold', x === b)); } });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const qty = readQty(f, 'ws-qty'), why = f.querySelector('#ws-why').value.trim(), err = $('.form-error', f);
    if (!qty) { err.textContent = 'اكتب الكمية.'; return; }
    if (!why) { err.textContent = 'اكتب السبب.'; return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('inv_waste', { p_cafe: cafe.id, p_material: mid, p_qty: qty, p_note: why });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    md.close(); toast('سُجّل الهدر'); load();
  });
}

// ---------- الوصفات ----------
const recipeText = (r) => r.map((l) => { const m = matById(l.material_id); return m ? `${m.name} ${fmtQty(l.qty, m.unit)}` : ''; }).filter(Boolean).join(' · ');
const marginOf = (it) => ({ amount: it.price - it.cost, pct: it.price ? Math.round(((it.price - it.cost) / it.price) * 100) : 0 });
function renderRecipes() {
  if (!data.items.length) { $('[data-body]').innerHTML = '<div class="state"><h3>لا توجد أصناف في المنيو</h3><p>أضف أصنافاً من «إدارة المنيو» أولاً.</p></div>'; return; }
  const none = data.items.filter((i) => !i.recipe.length).length;
  const cats = [...new Set(data.items.map((i) => i.category))];
  $('[data-body]').innerHTML = `<p class="muted" style="margin-bottom:12px">الوصفة هي ما يدخل في الصنف الواحد. عند بيع الصنف تُخصم هذه الكميات من المخزون تلقائياً.${none ? ` <b>${fmtNum(none)} ${none === 1 ? 'صنف' : 'أصناف'} بلا وصفة.</b>` : ''}</p>
    ${cats.map((c) => `<h3 class="list-title">${esc(c)}</h3><div class="cards">${data.items.filter((i) => i.category === c).map((it) => {
      const mg = marginOf(it);
      return `<article class="card staff-card" data-item="${it.id}"><header><b>${esc(it.name)}</b><span class="num muted">${esc(fmtPrice(it.price))}</span></header>
        ${it.recipe.length ? `<p class="muted">${esc(recipeText(it.recipe))}</p>
          <p>الكلفة <b class="num">${esc(fmtPrice(it.cost))}</b> · الربح <b class="num pct-text ${mg.pct >= 60 ? 'ok' : mg.pct >= 35 ? 'warn' : 'danger'}">${esc(fmtPrice(mg.amount))} (${fmtNum(mg.pct)}%)</b></p>`
        : '<p><span class="badge badge-warn">بلا وصفة</span> <small class="muted">لا يُخصم شيء عند بيعه</small></p>'}
        <div class="row"><button class="btn btn-sm" type="button" data-recipe>✏️ ${it.recipe.length ? 'تعديل الوصفة' : 'أضف وصفة'}</button></div></article>`;
    }).join('')}</div>`).join('')}`;
}

function editRecipe(itemId) {
  const it = data.items.find((i) => i.id === itemId);
  if (!data.materials.length) { toast('أضف مواد أولاً من تبويب «المواد».', true); return; }
  const rows = it.recipe.map((l) => ({ ...l, qty: Number(l.qty) }));
  const md = openModal(`وصفة ${it.name}`, `<div data-rows></div>
    <button class="btn btn-sm" type="button" data-add-row style="margin:6px 0 14px">+ مادة</button>
    <div class="card" data-sum style="padding:12px 14px;margin-bottom:12px"></div>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="button" data-save-recipe style="width:100%">💾 حفظ الوصفة</button>`, { wide: true });
  const B = (s) => md.body.querySelector(s);
  const paint = () => {
    B('[data-rows]').innerHTML = rows.length ? rows.map((r, i) => {
      const m = matById(r.material_id);
      return `<div class="cat-line" data-i="${i}"><select class="input" data-r-mat aria-label="المادة">${data.materials.map((x) => `<option value="${x.id}" ${x.id === r.material_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <input class="input num" data-r-qty inputmode="decimal" dir="ltr" value="${r.qty ? esc(fmtDec(r.qty, 3)) : ''}" style="max-width:110px" aria-label="الكمية">
        <small class="muted">${esc(UNITS[m.unit].name)}</small>
        <button class="btn btn-sm btn-icon btn-ghost" type="button" data-r-del aria-label="احذف">✕</button></div>`;
    }).join('') : '<p class="muted">لا توجد مواد في هذه الوصفة بعد.</p>';
    sum();
  };
  const sum = () => {
    const cost = rows.reduce((a, r) => a + (Number(r.qty) || 0) * Number(matById(r.material_id)?.cost || 0), 0);
    const mg = it.price - cost, pct = it.price ? Math.round((mg / it.price) * 100) : 0;
    B('[data-sum]').innerHTML = `<div class="row" style="justify-content:space-between"><span>سعر البيع</span><b class="num">${esc(fmtPrice(it.price))}</b></div>
      <div class="row" style="justify-content:space-between"><span>كلفة المواد</span><b class="num">${esc(fmtPrice(Math.round(cost)))}</b></div>
      <div class="row" style="justify-content:space-between"><span>الربح</span><b class="num pct-text ${pct >= 60 ? 'ok' : pct >= 35 ? 'warn' : 'danger'}">${esc(fmtPrice(Math.round(mg)))} (${fmtNum(pct)}%)</b></div>
      ${rows.some((r) => !Number(matById(r.material_id)?.cost)) ? '<small class="muted">بعض المواد ليس لها كلفة بعد: سجّل شراءها لتظهر الكلفة صحيحة.</small>' : ''}`;
  };
  paint();
  md.body.addEventListener('input', (e) => {
    const line = e.target.closest('[data-i]'); if (!line) return;
    const r = rows[Number(line.dataset.i)];
    if (e.target.matches('[data-r-qty]')) { r.qty = parseQty(e.target.value) || 0; sum(); }
  });
  md.body.addEventListener('change', (e) => {
    const line = e.target.closest('[data-i]'); if (!line || !e.target.matches('[data-r-mat]')) return;
    rows[Number(line.dataset.i)].material_id = Number(e.target.value); paint();
  });
  md.body.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.addRow !== undefined) {
      const free = data.materials.find((m) => !rows.some((r) => r.material_id === m.id));
      if (!free) { toast('كل المواد موجودة في الوصفة.', true); return; }
      rows.push({ material_id: free.id, qty: 0 }); paint();
      md.body.querySelector(`[data-i="${rows.length - 1}"] [data-r-qty]`).focus();
    } else if (b.dataset.rDel !== undefined) { rows.splice(Number(b.closest('[data-i]').dataset.i), 1); paint(); }
    else if (b.dataset.saveRecipe !== undefined) {
      const err = B('.form-error');
      if (rows.some((r) => !(r.qty > 0))) { err.textContent = 'اكتب كمية لكل مادة (أو احذفها).'; return; }
      if (new Set(rows.map((r) => r.material_id)).size !== rows.length) { err.textContent = 'توجد مادة مكررة.'; return; }
      withBusy(b, true);
      const { error } = await sb.rpc('inv_set_recipe', { p_cafe: cafe.id, p_item: itemId, p_lines: rows.map((r) => ({ material_id: r.material_id, qty: String(round3(r.qty)) })) });
      withBusy(b, false);
      if (error) { err.textContent = errText(error); return; }
      md.close(); toast(`حُفظت وصفة ${it.name} ✓`); load();
    }
  });
}

// ---------- الجرد ----------
function renderCount() {
  if (!data.materials.length) { $('[data-body]').innerHTML = '<div class="state"><h3>لا توجد مواد بعد</h3></div>'; return; }
  $('[data-body]').innerHTML = `<p class="muted" style="margin-bottom:12px">عُدّ الموجود فعلياً واكتبه. المادة التي تتركها فارغة لا تتغير. يُسجَّل الفرق في الحركات ويظهر في التقرير.</p>
    <div class="table-wrap"><table class="data" data-count><thead><tr><th>المادة</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th></tr></thead><tbody>
    ${data.materials.map((m) => `<tr data-mat="${m.id}"><td><b>${esc(m.name)}</b></td><td class="num">${esc(fmtQty(m.stock, m.unit))}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap"><input class="input num" data-counted inputmode="decimal" dir="ltr" style="width:110px" aria-label="المعدود من ${esc(m.name)}"><small class="muted">${esc(UNITS[m.unit].name)}</small></div></td>
      <td class="num" data-diff>—</td></tr>`).join('')}
    </tbody></table></div>
    <div class="panel" style="margin-top:14px"><div class="field"><label for="ct-note">ملاحظة (اختياري)</label><input class="input" id="ct-note" maxlength="150" placeholder="مثلاً: جرد آخر الشهر"></div>
      <button class="btn btn-add" type="button" data-save-count>💾 حفظ الجرد</button><p class="form-error" role="alert"></p></div>`;
}
function countDiffs() {
  const lines = [];
  document.querySelectorAll('[data-count] tr[data-mat]').forEach((tr) => {
    const m = matById(Number(tr.dataset.mat)), raw = tr.querySelector('[data-counted]').value.trim(), cell = tr.querySelector('[data-diff]');
    if (!raw) { cell.textContent = '—'; cell.className = 'num'; return; }
    const v = parseQty(raw);
    if (v === null) { cell.textContent = 'رقم خاطئ'; cell.className = 'num pct-text danger'; lines.push(null); return; }
    const d = round3(v - Number(m.stock));
    cell.textContent = d === 0 ? 'مطابق ✓' : `${d > 0 ? '+' : '−'}${fmtQty(Math.abs(d), m.unit)}`;
    cell.className = `num pct-text ${d === 0 ? 'ok' : d > 0 ? 'warn' : 'danger'}`;
    lines.push({ material_id: m.id, counted: String(v), d });
  });
  return lines;
}
async function saveCount(btn) {
  const lines = countDiffs(), err = $('[data-body] .form-error');
  if (lines.includes(null)) { err.textContent = 'يوجد رقم خاطئ في الجدول.'; return; }
  if (!lines.length) { err.textContent = 'اكتب الكمية المعدودة لمادة واحدة على الأقل.'; return; }
  const changed = lines.filter((l) => l.d !== 0).length;
  if (!await confirmDialog(`حفظ الجرد؟ ${changed ? `سيُصحَّح رصيد ${fmtNum(changed)} ${changed === 1 ? 'مادة' : 'مواد'}.` : 'كل المعدود مطابق.'}`, 'حفظ الجرد', false)) return;
  withBusy(btn, true);
  const { data: r, error } = await sb.rpc('inv_count', { p_cafe: cafe.id, p_lines: lines.map(({ material_id, counted }) => ({ material_id, counted })), p_note: $('#ct-note').value.trim() });
  withBusy(btn, false);
  if (error) { err.textContent = errText(error); return; }
  toast(r.changed ? `حُفظ الجرد ✓ ${r.value < 0 ? 'نقص' : 'زيادة'} بقيمة ${fmtPrice(Math.abs(r.value))}` : 'حُفظ الجرد ✓ كل شيء مطابق');
  tab = 'moves'; load();
}

// ---------- الحركات ----------
function renderMoves() {
  if (!data.moves.length) { $('[data-body]').innerHTML = '<div class="state"><h3>لا توجد حركات بعد</h3><p>تظهر هنا عمليات الشراء والبيع والهدر والجرد.</p></div>'; return; }
  const fmtWhen = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', day: 'numeric', month: 'short' }).format(new Date(ts));
  $('[data-body]').innerHTML = `<p class="muted" style="margin-bottom:10px">آخر ${fmtNum(data.moves.length)} حركة.</p>
    <div class="table-wrap"><table class="data"><thead><tr><th>الوقت</th><th>المادة</th><th>الحركة</th><th>الكمية</th><th>الرصيد بعدها</th>${boss() ? '<th>القيمة</th>' : ''}<th>الموظف</th><th>ملاحظة</th></tr></thead><tbody>
    ${data.moves.map((mv) => { const [kl, kc] = KIND[mv.kind]; const qn = Number(mv.qty); return `<tr><td class="num">${esc(fmtWhen(mv.at))} ${esc(fmtTime(mv.at))}</td><td>${esc(mv.name)}</td>
      <td><span class="badge ${kc}">${kl}</span></td><td class="num pct-text ${qn >= 0 ? 'ok' : 'danger'}">${qn >= 0 ? '+' : '−'}${esc(fmtQty(Math.abs(qn), mv.unit))}</td>
      <td class="num">${esc(fmtQty(mv.stock_after, mv.unit))}</td>${boss() ? `<td class="num">${Number(mv.value) ? esc(fmtPrice(Math.round(mv.value))) : '—'}</td>` : ''}
      <td>${esc(mv.by || (mv.kind === 'sale' ? 'طلب زبون' : ''))}</td><td class="wrap">${mv.order_no ? `طلب #${fmtNum(mv.order_no)}` : ''}${mv.note && mv.order_no ? ' · ' : ''}${esc(mv.kind === 'cancel' ? '' : mv.note)}</td></tr>`; }).join('')}
    </tbody></table></div>`;
}

// ---------- الكلفة والربح ----------
const TZ = 'Asia/Damascus';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const RANGES = [['today', 'اليوم'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['last-month', 'الشهر الماضي']];
function rangeDates() {
  const t = today();
  if (range === 'today') return [t, t];
  if (range === 'week') return [addDays(t, -6), t];
  if (range === 'month') return [`${t.slice(0, 8)}01`, t];
  const to = addDays(`${t.slice(0, 8)}01`, -1); return [`${to.slice(0, 8)}01`, to];
}
const bars = (list, cls = '') => {
  const max = Math.max(...list.map((x) => x.value), 1);
  return `<ul class="ch-bars">${list.map((x) => `<li tabindex="0"><span class="ch-label">${esc(x.label)}</span>
    <span class="ch-track"><span class="ch-fill ${cls}" style="width:${Math.max((x.value / max) * 100, x.value ? 2 : 0)}%"></span></span>
    <span class="ch-value num">${esc(x.text)}</span></li>`).join('')}</ul>`;
};
async function renderReport() {
  $('[data-body]').innerHTML = `<div class="filters">${RANGES.map(([k, l]) => `<button class="btn btn-sm${range === k ? ' on' : ''}" type="button" data-range="${k}">${l}</button>`).join('')}</div>
    <div data-rep><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>`;
  const [from, to] = rangeDates();
  const { data: r, error } = await sb.rpc('inv_report', { p_cafe: cafe.id, p_from: from, p_to: to });
  const box = $('[data-rep]'); if (!box) return;
  if (error) { box.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
  const gross = r.sales - r.cogs, gp = r.sales ? Math.round((gross / r.sales) * 100) : 0;
  const withRecipe = data.items.filter((i) => i.recipe.length).sort((a, b) => marginOf(a).pct - marginOf(b).pct);
  const empty = (t) => `<p class="ch-empty muted">${t}</p>`;
  box.innerHTML = `<div class="kpis">
      <div class="kpi gold"><small>المبيعات (المدفوعة)</small><b class="num">${esc(fmtPrice(r.sales))}</b></div>
      <div class="kpi"><small>كلفة المواد للمبيعات</small><b class="num">${esc(fmtPrice(r.cogs))}</b></div>
      <div class="kpi ${gross >= 0 ? 'ok' : 'danger'}"><small>الربح الإجمالي (${fmtNum(gp)}%)</small><b class="num">${esc(fmtPrice(gross))}</b></div>
      <div class="kpi danger"><small>الهدر</small><b class="num">${esc(fmtPrice(r.waste))}</b></div>
      <div class="kpi"><small>المشتريات</small><b class="num">${esc(fmtPrice(r.purchases))}</b></div>
      <div class="kpi ${r.count_diff === 0 ? '' : r.count_diff > 0 ? 'warn' : 'danger'}"><small>فروقات الجرد</small><b class="num">${r.count_diff === 0 ? '—' : `${r.count_diff > 0 ? 'زيادة' : 'نقص'} ${esc(fmtPrice(Math.abs(r.count_diff)))}`}</b></div>
    </div>
    <p class="muted" style="margin:-6px 0 14px;font-size:13px">كلفة المواد محسوبة من الوصفات بمتوسط سعر الشراء. الأصناف التي ليس لها وصفة لا تظهر كلفتها هنا.</p>
    <div class="ch-grid-2">
      <section class="card ch-card"><h3>أكثر المواد استهلاكاً</h3>${r.usage.length ? bars(r.usage.map((u) => ({ label: u.name, value: u.value, text: `${fmtQty(u.qty, u.unit)} · ${fmtPrice(u.value)}` }))) : empty('لا يوجد استهلاك في هذه الفترة.')}</section>
      <section class="card ch-card"><h3>الهدر</h3>${r.waste_list.length ? bars(r.waste_list.map((u) => ({ label: u.name, value: u.value, text: `${fmtQty(u.qty, u.unit)} · ${fmtPrice(u.value)}` })), 'bad') : empty('لا يوجد هدر في هذه الفترة 👌')}</section>
      <section class="card ch-card wide"><h3>ربح كل صنف (من الأقل)</h3>${withRecipe.length ? bars(withRecipe.map((i) => { const mg = marginOf(i); return { label: i.name, value: Math.max(mg.pct, 0), text: `${fmtNum(mg.pct)}% · ${fmtPrice(mg.amount)}` }; }), 'ok') : empty('أضف وصفات للأصناف لتظهر أرباحها.')}</section>
    </div>`;
}

// ---------- الأحداث ----------
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-q]')) { q = e.target.value.trim().toLowerCase(); const pos = e.target.selectionStart; renderMaterials(); const i = $('[data-q]'); i.focus(); i.setSelectionRange(pos, pos); }
  else if (e.target.matches('[data-counted]')) countDiffs();
});
document.addEventListener('click', (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const mat = Number(b.closest('[data-mat]')?.dataset.mat) || null;
  if (b.dataset.tab) { tab = b.dataset.tab; render(); }
  else if (b.dataset.range) { range = b.dataset.range; renderReport(); }
  else if (b.dataset.newMat !== undefined) editMaterial(null);
  else if (b.dataset.editMat !== undefined) editMaterial(mat);
  else if (b.dataset.delMat !== undefined) delMaterial(mat);
  else if (b.dataset.buy !== undefined) buy(mat);
  else if (b.dataset.waste !== undefined) waste(mat);
  else if (b.dataset.recipe !== undefined) editRecipe(Number(b.closest('[data-item]').dataset.item));
  else if (b.dataset.saveCount !== undefined) saveCount(b);
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
