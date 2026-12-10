// =========================================================
// نقطة البيع (طلب جديد من الكاشير) بعمودين متل ديلي دوز:
// الأصناف مع بحث متسامح وأقسام | الطلب الحالي مع الكمية والملاحظة وأزرار الإرسال ظاهرة دايماً.
// سعر خاص لسطر وسطر يدوي: للمالك والمدير، وللكاشير إذا المالك سمحله (القاعدة بتفحص كمان، pv_0013).
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber } from '../core.js';
import { withBusy } from './kit.js';
import { searchSorted } from './search.js';
import { placeOrder, cacheGet, cacheSet, isNetError } from './offline-kit.js';
import { tableText, tableOff } from './tables-kit.js';

const MAX_NOTE = 200;
const newKey = () => Math.random().toString(36).slice(2, 9);

/**
 * بيرسم نقطة البيع جوّا host.
 * opts: { cafe, settings: {tables, can_price}, canPay, onBack(), onSent(order, andPay) }
 * بيرجّع { close() }
 */
export function mountPOS(host, opts) {
  const { cafe } = opts;
  let menu = { categories: [], items: [] };
  let cat = 'all', q = '', kind = 'counter', table = '';
  let lines = [];            // {key, id, name, price, menuPrice, qty, note, manual}
  let editing = null;        // مفتاح السطر الذي يُعدَّل سعره
  const canPrice = () => !!opts.settings.can_price;
  const items = () => menu.items.filter((i) => i.available);
  const byId = (id) => menu.items.find((i) => i.id === id);
  const qtyOf = (id) => lines.filter((l) => l.id === id).reduce((a, l) => a + l.qty, 0);
  const total = () => lines.reduce((a, l) => a + l.price * l.qty, 0);
  document.body.classList.add('pos-open');
  // عمود الطلب بيلزق تحت الشريط العلوي: منقيس طول الشريط الحقيقي
  const fitTop = () => {
    const t = document.querySelector('.topbar'), tk = host.querySelector('.ticket');
    const top = Math.max((t?.offsetHeight || 60) + 8, tk ? tk.getBoundingClientRect().top + window.scrollY : 0);
    host.style.setProperty('--pos-top', `${Math.round(top)}px`);
  };
  window.addEventListener('resize', fitTop);

  host.innerHTML = `
    <h2 class="sr-only">طلب جديد</h2>
    <div class="pos">
      <section>
        <div class="filters pos-top-row"><button class="btn btn-sm" type="button" data-pos-back aria-label="العودة إلى الطلبات">→<span class="pos-back-txt"> الطلبات</span></button>
          <input class="input" type="search" data-search placeholder="🔍 ابحث عن صنف…" aria-label="ابحث عن صنف"></div>
        <div class="filters" data-cats></div>
        <div class="pos-tiles" data-tiles><div class="state"><div class="spinner"></div>جارٍ تحميل المنيو…</div></div>
      </section>
      <aside class="card ticket" aria-label="الطلب الحالي">
        <div class="row" style="justify-content:space-between">
          <h3 style="font-size:17px">🧾 الطلب الحالي</h3>
          <button class="btn btn-sm btn-ghost" data-clear type="button">تفريغ</button>
        </div>
        <div class="row" style="margin-top:10px">
          <div class="seg">${[['counter', 'كاونتر'], ['table', 'طاولة'], ['takeaway', 'سفري']].map(([k, l]) => `<button type="button" data-kind="${k}">${l}</button>`).join('')}</div>
          <select class="input hidden" data-table style="width:auto;min-width:110px" aria-label="رقم الطاولة">
            <option value="">اختر الطاولة</option>
            ${Array.from({ length: Math.max(opts.settings.tables, 1) }, (_, i) => `<option value="${i + 1}">${esc(tableText(i + 1))}${tableOff(i + 1) ? ' (موقوفة)' : ''}</option>`).join('')}
          </select>
        </div>
        <input class="input pos-name" data-name maxlength="40" placeholder="اسم الزبون (اختياري)" aria-label="اسم الزبون">
        <div class="ticket-lines" data-lines></div>
        ${canPrice() ? `<details class="pos-manual" data-manual>
          <summary class="btn btn-sm btn-ghost">+ سطر يدوي (صنف غير موجود في المنيو)</summary>
          <form class="row" data-manual-form novalidate>
            <input class="input" name="name" maxlength="80" placeholder="الاسم" aria-label="اسم السطر" style="flex:2;min-width:110px">
            <input class="input num" name="price" inputmode="numeric" dir="ltr" placeholder="السعر" aria-label="السعر" style="flex:1;min-width:80px">
            <button class="btn btn-sm btn-gold" type="submit">أضف</button></form></details>` : ''}
        <input class="input pos-note" data-note maxlength="${MAX_NOTE}" placeholder="ملاحظة على الطلب (اختياري)" aria-label="ملاحظة على الطلب">
        <div class="ticket-foot">
        <div data-totals></div>
        <p class="form-error" data-err role="alert"></p>
        <div class="row send-row">
          ${opts.canPay ? '<button class="btn btn-gold" data-send data-and-pay type="button" style="flex:1;min-height:48px">💵 إرسال ودفع</button>' : ''}
          <button class="btn ${opts.canPay ? '' : 'btn-add'}" data-send type="button" style="${opts.canPay ? '' : 'flex:1;'}min-height:48px">إرسال إلى المطبخ ✓</button>
        </div></div>
      </aside>
    </div>`;
  const B = (s) => host.querySelector(s);

  function paintCats() {
    B('[data-cats]').innerHTML = `<button class="btn btn-sm${cat === 'all' ? ' on' : ''}" data-cat="all" type="button">الكل</button>`
      + menu.categories.filter((c) => items().some((i) => i.category_id === c.id))
        .map((c) => `<button class="btn btn-sm${String(cat) === String(c.id) ? ' on' : ''}" data-cat="${c.id}" type="button">${esc(c.name)}</button>`).join('');
  }
  function paintTiles() {
    // البحث بيدوّر بكل الأقسام حتى لو قسم معيّن محدد
    const list = q ? searchSorted(items(), q, (i) => [i.name], (i) => i.name) : items().filter((i) => cat === 'all' || i.category_id === Number(cat));
    B('[data-tiles]').innerHTML = list.map((i) => `<button class="pos-tile" data-item="${i.id}" type="button">
        ${qtyOf(i.id) ? `<span class="in-cart num">${fmtNum(qtyOf(i.id))}</span>` : ''}<b>${esc(i.name)}</b><small class="num">${esc(fmtPrice(i.offer_price ?? i.price))}${i.offer_price != null ? ' <span class="badge line-tag">عرض</span>' : ''}</small></button>`).join('')
      || `<div class="state"><h3>${q ? 'لا يوجد صنف بهذا الاسم' : 'لا توجد أصناف متوفرة'}</h3>${q && canPrice() ? '<p>يمكنك إضافته سطراً يدوياً في الطلب.</p>' : ''}</div>`;
  }
  function paintTicket() {
    host.querySelectorAll('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === kind));
    B('[data-table]').classList.toggle('hidden', kind !== 'table');
    B('[data-name]').classList.toggle('hidden', kind === 'table');   // طلب الطاولة يُعرف برقمها فقط
    B('[data-table]').value = table;
    const box = B('[data-lines]');
    if (!lines.length) {
      box.innerHTML = '<p class="muted" style="text-align:center;padding:24px 0">اضغط على الأصناف لإضافتها</p>';
    } else {
      box.innerHTML = lines.map((l) => {
        const custom = !l.manual && l.price !== l.menuPrice;
        const priceTpl = editing === l.key
          ? `<form class="price-edit" data-price-form novalidate><input class="input num" name="price" inputmode="numeric" dir="ltr" value="${esc(fmtNum(l.price))}" aria-label="سعر الوحدة">
              <button class="btn btn-sm btn-gold" type="submit">تم</button></form>`
          : canPrice() ? `<button class="line-price${custom || l.manual ? ' custom' : ''}" data-edit-price type="button" title="تغيير سعر الوحدة"><span class="num">${esc(fmtPrice(l.price))}</span> ✎</button>
              ${custom ? '<button class="line-price" data-reset-price type="button">↺ سعر المنيو</button>' : ''}`
            : `<span class="line-price num">${esc(fmtPrice(l.price))}</span>`;
        return `<div class="cart-line" data-key="${l.key}">
          <div class="row" style="justify-content:space-between;flex-wrap:nowrap">
            <div style="min-width:0"><b style="font-size:14px">${esc(l.name)}</b>${l.manual ? ' <span class="badge">يدوي</span>' : ''}<br>${priceTpl}</div>
            <div class="stepper" style="display:flex;align-items:center;gap:6px">
              <button class="btn btn-sm" data-dec type="button" aria-label="أنقص ${esc(l.name)}">−</button>
              <span class="num" style="min-width:20px;text-align:center;font-weight:800">${fmtNum(l.qty)}</span>
              <button class="btn btn-sm btn-gold" data-inc type="button" aria-label="زد ${esc(l.name)}">+</button>
            </div>
          </div>
          <input class="input" data-line-note maxlength="${MAX_NOTE}" placeholder="ملاحظة (اختياري)" value="${esc(l.note)}" aria-label="ملاحظة ${esc(l.name)}">
        </div>`;
      }).join('');
    }
    paintTotals();
  }
  function paintTotals() {
    const custom = lines.some((l) => l.manual || l.price !== l.menuPrice);
    B('[data-totals]').innerHTML = lines.length ? `<div class="totals">
      <div class="row" style="justify-content:space-between"><span>الإجمالي${custom ? ' <small class="muted">(يتضمن سعراً خاصاً)</small>' : ''}</span>
        <b class="num pay-total" style="margin:0;font-size:22px">${esc(fmtPrice(total()))}</b></div></div>` : '';
    host.querySelectorAll('[data-send]').forEach((b) => { b.disabled = !lines.length; });
  }
  const paintAll = () => { paintCats(); paintTiles(); paintTicket(); };

  function add(id) {
    const it = byId(id);
    if (!it || !it.available) return;
    if (qtyOf(id) >= 50) { toast('الحد الأقصى 50 من الصنف الواحد.', true); return; }
    const l = lines.find((x) => x.id === id && !x.note && x.price === x.menuPrice);
    if (l) l.qty += 1;
    // سعر العرض (إن وُجد) هو سعر المنيو الآن، والخادم يحسبه بنفسه
    else lines.push({ key: newKey(), id, name: it.name, price: it.offer_price ?? it.price, menuPrice: it.offer_price ?? it.price, qty: 1, note: '', manual: false });
    paintTiles(); paintTicket();
  }

  async function send(btn) {
    const err = B('[data-err]');
    err.textContent = '';
    if (!lines.length) { err.textContent = 'أضف صنفاً واحداً على الأقل.'; return; }
    if (kind === 'table' && !table) { err.textContent = 'اختر رقم الطاولة.'; B('[data-table]').focus(); return; }
    if (lines.length > 30) { err.textContent = 'الطلب كبير جداً (أكثر من 30 سطراً).'; return; }
    const payload = lines.map((l) => (l.manual
      ? { manual: true, name: l.name, price: l.price, qty: l.qty, note: l.note.trim() }
      : { id: l.id, qty: l.qty, note: l.note.trim(), ...(l.price !== l.menuPrice ? { price: l.price } : {}) }));
    const args = {
      p_kind: kind, p_table: kind === 'table' ? Number(table) : null,
      p_name: kind === 'table' ? '' : B('[data-name]').value.trim(), p_note: B('[data-note]').value.trim(), p_lines: payload,
    };
    // ما يُعرض ويُطبع إذا حُفظ الطلب على الجهاز دون اتصال
    const view = { kind, table: args.p_table, name: args.p_name, note: args.p_note,
      lines: lines.map((l) => ({ name: l.name, qty: l.qty, note: l.note.trim(), price: l.price })),
      total: lines.reduce((a, l) => a + l.price * l.qty, 0) };
    withBusy(btn, true);
    const res = await placeOrder(cafe.id, args, view);
    withBusy(btn, false);
    if (res.error) { err.textContent = errText(res.error); return; }
    lines = []; editing = null; table = ''; q = '';
    B('[data-name]').value = ''; B('[data-note]').value = ''; B('[data-search]').value = '';
    paintAll();
    if (res.queued) {
      toast(`لا يوجد اتصال: حُفظ الطلب على هذا الجهاز، وسيُرسل إلى المطبخ تلقائياً عند عودة الإنترنت${btn.dataset.andPay !== undefined ? '. سجّل الدفع بعد وصوله' : ''}.`);
      opts.onQueued?.(res.queued);
      return;
    }
    toast(`أُرسل الطلب #${res.data.no} إلى المطبخ ✓`);
    opts.onSent(res.data, btn.dataset.andPay !== undefined);
  }

  // ---------- الأحداث ----------
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.posBack !== undefined) { opts.onBack(); return; }
    if (b.dataset.item) { add(Number(b.dataset.item)); return; }
    if (b.dataset.cat) { cat = b.dataset.cat; paintCats(); paintTiles(); return; }
    if (b.dataset.kind) { kind = b.dataset.kind; paintTicket(); if (kind === 'table') B('[data-table]').focus(); return; }
    if (b.dataset.clear !== undefined) { lines = []; editing = null; paintTiles(); paintTicket(); return; }
    if (b.dataset.send !== undefined) { send(b); return; }
    const row = b.closest('[data-key]');
    const l = row && lines.find((x) => x.key === row.dataset.key);
    if (!l) return;
    if (b.dataset.editPrice !== undefined) {
      editing = l.key; paintTicket();
      const inp = host.querySelector('[data-price-form] input'); inp?.focus(); inp?.select();
    } else if (b.dataset.resetPrice !== undefined) { l.price = l.menuPrice; paintTicket(); }
    else if (b.dataset.inc !== undefined) {
      if ((l.manual ? l.qty : qtyOf(l.id)) >= 50) return;
      l.qty += 1; paintTiles(); paintTicket();
    } else if (b.dataset.dec !== undefined) {
      l.qty -= 1;
      if (l.qty <= 0) lines = lines.filter((x) => x !== l);
      paintTiles(); paintTicket();
    }
  });
  host.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.matches('[data-price-form]')) {
      const l = lines.find((x) => x.key === f.closest('[data-key]').dataset.key);
      const v = parseNumber(f.elements.price.value);
      if (v === null || v > 100000000) { toast('اكتب سعراً صحيحاً.', true); f.elements.price.focus(); return; }
      if (l) l.price = v;
      editing = null; paintTicket();
    } else if (f.matches('[data-manual-form]')) {
      const el = f.elements, name = el.name.value.trim().replace(/\s+/g, ' '), price = parseNumber(el.price.value);
      if (!name) { toast('اكتب اسم السطر.', true); el.name.focus(); return; }
      if (price === null || price > 100000000) { toast('اكتب سعراً صحيحاً.', true); el.price.focus(); return; }
      lines.push({ key: newKey(), id: null, name: name.slice(0, 80), price, menuPrice: price, qty: 1, note: '', manual: true });
      f.reset(); B('[data-manual]').open = false;
      paintTicket();
    }
  });
  host.addEventListener('input', (e) => {
    if (e.target.matches('[data-search]')) { q = e.target.value.trim(); paintTiles(); return; }
    if (e.target.matches('[data-line-note]')) {
      const l = lines.find((x) => x.key === e.target.closest('[data-key]').dataset.key);
      if (l) l.note = e.target.value.slice(0, MAX_NOTE);
    }
  });
  host.addEventListener('change', (e) => { if (e.target.matches('[data-table]')) table = e.target.value; });
  // Enter بالبحث: إذا في صنف واحد (أو الأول) بيضيفه
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-search]')) return;
    e.preventDefault();
    const first = B('[data-tiles] [data-item]');
    if (first) { add(Number(first.dataset.item)); e.target.select(); }
  });

  (async () => {
    let { data, error } = await sb.rpc('menu_admin', { p_cafe: cafe.id });
    if (!error) cacheSet(`menu-${cafe.id}`, data);
    else if (isNetError(error) && (data = cacheGet(`menu-${cafe.id}`))) error = null;   // دون اتصال: آخر منيو محفوظ
    if (error) { B('[data-tiles]').innerHTML = `<div class="state"><h3>تعذّر تحميل المنيو</h3><p>${esc(isNetError(error) ? 'لا يوجد اتصال، ولا توجد نسخة محفوظة من المنيو على هذا الجهاز بعد. افتح نقطة البيع مرة واحدة مع الإنترنت.' : errText(error))}</p></div>`; return; }
    menu = data;
    paintAll();
    B('[data-search]').focus();
  })();
  paintTicket();
  requestAnimationFrame(fitTop);

  return {
    close() { document.body.classList.remove('pos-open'); window.removeEventListener('resize', fitTop); },
    setSettings(s) { opts.settings = s; },
  };
}
